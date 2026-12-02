import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { onSwMessage } from '../../lib/pwa';
import { inAppPath } from '../../lib/utils';

/**
 * Clicking a web push notification while GrandHR is already open focuses that
 * tab and the service worker posts { type: 'navigate', url } to it (sw.js).
 * This opens the notification's page in the tab. Renders nothing.
 */
export function SwNavigationListener() {
  const navigate = useNavigate();
  useEffect(
    () =>
      onSwMessage((data) => {
        if (data?.type !== 'navigate') return;
        const to = inAppPath(data.url);
        if (to) navigate(to);
      }),
    [navigate]
  );
  return null;
}

export default SwNavigationListener;
