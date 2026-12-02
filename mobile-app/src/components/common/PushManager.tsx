import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { useAuthStore } from '../../store/useAuthStore';
import { useNotificationStore } from '../../store/useNotificationStore';
import { PushService, pushTarget } from '../../services/push.service';
import { openNotification } from '../../navigation/navigationRef';

/**
 * Headless component: registers the device for push when authenticated,
 * keeps the in-app notification list fresh, and opens the screen a tapped
 * notification points at. Has no visual output.
 */
export default function PushManager() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const fetchNotifications = useNotificationStore((s) => s.fetch);

  // Taps. Listening even while signed out lets a tap that launched the app
  // wait for sign-in (openNotification keeps it until a navigator can take it).
  useEffect(() => {
    let lastHandled: string | null = null;

    const handleTap = (response: Notifications.NotificationResponse) => {
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      // A cold-start tap can arrive both from getLastTap() and the listener.
      const id = response.notification.request.identifier;
      if (id && id === lastHandled) return;
      lastHandled = id;

      const { link, type, notificationId } = pushTarget(response);
      openNotification(link, type);
      PushService.clearLastTap();
      if (notificationId && useAuthStore.getState().isAuthenticated) {
        void useNotificationStore.getState().markAsRead(notificationId);
      }
    };

    const launchTap = PushService.getLastTap();
    if (launchTap) handleTap(launchTap);
    return PushService.attachListeners({ onTap: handleTap });
  }, []);

  // Registration, and refreshing the in-app list when something arrives.
  useEffect(() => {
    if (!isAuthenticated) {
      // Drop the cached token on sign-out so the next user gets a fresh
      // registration on the same device.
      PushService.clearStoredToken().catch(() => {});
      return;
    }

    let cancelled = false;
    PushService.register().catch(() => {});

    const detach = PushService.attachListeners({
      onReceive: () => {
        if (!cancelled) fetchNotifications().catch(() => {});
      },
      onTap: () => {
        if (!cancelled) fetchNotifications().catch(() => {});
      },
    });

    return () => {
      cancelled = true;
      detach();
    };
  }, [isAuthenticated, fetchNotifications]);

  return null;
}
