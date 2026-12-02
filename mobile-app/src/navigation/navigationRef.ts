import { CommonActions, createNavigationContainerRef } from '@react-navigation/native';
import { NavigatorKind, navigatorKindFor, targetForNotification } from './notificationRoutes';

/** Lets code outside screens (push taps) navigate. Passed to <NavigationContainer ref>. */
export const navigationRef = createNavigationContainerRef();

/** The tab navigator currently mounted, or null on the sign-in screens / before mount. */
export function currentNavigatorKind(): NavigatorKind | null {
  if (!navigationRef.isReady()) return null;
  return navigatorKindFor(navigationRef.getRootState()?.routeNames);
}

// A notification tap waiting for the right navigator: a cold start that's
// still loading, the consent screen, or a signed-out user. Dropped after a
// while so a stale tap can't yank someone to a screen much later.
const PENDING_TTL_MS = 10 * 60 * 1000;
const RETRY_MS = 250;
const RETRIES = 20;
let pending: { link: string | null; type: string | null; at: number } | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Open the screen a notification points at. If the app isn't ready for it
 * yet, the request is kept and retried briefly, then again whenever the
 * navigation state changes (see AppNavigator), e.g. right after sign-in.
 */
export function openNotification(link?: string | null, type?: string | null): void {
  pending = { link: link ?? null, type: type ?? null, at: Date.now() };
  if (retryTimer) clearTimeout(retryTimer);
  let tries = 0;
  const attempt = () => {
    retryTimer = null;
    if (flushPendingNotification() || ++tries >= RETRIES || !pending) return;
    retryTimer = setTimeout(attempt, RETRY_MS);
  };
  attempt();
}

/** Navigate to the pending notification's screen if the app is ready. True once handled. */
export function flushPendingNotification(): boolean {
  if (!pending) return false;
  if (Date.now() - pending.at > PENDING_TTL_MS) {
    pending = null;
    return false;
  }
  const kind = currentNavigatorKind();
  if (!kind) return false;

  const { link, type } = pending;
  pending = null;
  const target = targetForNotification(link, type, kind);
  if (target) {
    navigationRef.dispatch(CommonActions.navigate({ name: target.name, params: target.params }));
  }
  return true;
}
