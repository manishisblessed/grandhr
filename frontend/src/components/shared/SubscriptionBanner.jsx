import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Persistent "renew your plan" banner. Shown after any API call is blocked
 * with 402 SUBSCRIPTION_INACTIVE (event dispatched by the axios client).
 * Reads stay available server-side, so the app keeps working read-only.
 */
export function SubscriptionBanner() {
  const { isCompanyAdmin } = useAuth();
  const [message, setMessage] = useState(null);

  useEffect(() => {
    const onInactive = (e) => {
      setMessage(e?.detail?.message || 'Your subscription is inactive. Renew your plan to continue making changes.');
    };
    window.addEventListener('grandhr:subscription-inactive', onInactive);
    return () => window.removeEventListener('grandhr:subscription-inactive', onInactive);
  }, []);

  if (!message) return null;

  return (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 md:px-8 py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-semibold">Subscription inactive.</span>
      <span>{message}</span>
      {isCompanyAdmin ? (
        <Link to="/pricing" className="font-semibold underline underline-offset-2 hover:text-amber-700">
          Renew now →
        </Link>
      ) : (
        <span className="text-amber-700">Ask your company admin to renew the plan.</span>
      )}
      <button
        onClick={() => setMessage(null)}
        className="ml-auto text-amber-700 hover:text-amber-900"
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
