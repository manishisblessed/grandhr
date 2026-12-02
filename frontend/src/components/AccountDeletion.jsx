import React from 'react';

/**
 * Public account-deletion instructions. Google Play policy requires apps with
 * user accounts to link to a web page describing how to request account and
 * data deletion — this is that page (linked from the store listing and the
 * mobile app's settings).
 */
const AccountDeletion = () => {
  return (
    <div className="min-h-screen bg-white">
      <main>
        <section className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white py-16">
          <div className="container mx-auto px-4 text-center">
            <h1 className="text-4xl md:text-5xl font-bold mb-4">Delete your GrandHR account</h1>
            <p className="text-lg text-white/90 max-w-2xl mx-auto">
              How to delete your account and what happens to your data
            </p>
          </div>
        </section>

        <section className="py-16">
          <div className="container mx-auto px-4 max-w-3xl space-y-10">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 mb-3">Delete from the app</h2>
              <ol className="list-decimal list-inside space-y-2 text-gray-700">
                <li>Open the GrandHR app and sign in.</li>
                <li>Go to <strong>Settings → Delete account</strong>.</li>
                <li>Confirm with your password.</li>
              </ol>
              <p className="text-gray-700 mt-3">
                Your account is deactivated immediately: you are signed out of all
                devices and can no longer log in.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-gray-900 mb-3">Delete by email</h2>
              <p className="text-gray-700">
                You can also request deletion by writing to{' '}
                <a href="mailto:support@grandhr.in" className="text-accent-600 font-semibold hover:text-accent-700">
                  support@grandhr.in
                </a>{' '}
                from the email address on your account. We process requests within 30 days.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-gray-900 mb-3">What is deleted, and what is kept</h2>
              <ul className="list-disc list-inside space-y-2 text-gray-700">
                <li>
                  Your login is permanently disabled and your account email is
                  anonymized, so it no longer identifies you.
                </li>
                <li>
                  GrandHR is workplace software: your employer is the controller of
                  your employment records (attendance, leave, payroll). Records your
                  employer must keep to meet legal obligations — for example payroll
                  and statutory filings — are retained by them for the legally
                  required period.
                </li>
                <li>
                  To exercise data-subject rights over those records (access,
                  correction, erasure), contact your employer's HR team, or email us
                  and we will route the request.
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-gray-900 mb-3">Company accounts</h2>
              <p className="text-gray-700">
                If you are a company administrator and want your organization's
                entire workspace removed, email{' '}
                <a href="mailto:support@grandhr.in" className="text-accent-600 font-semibold hover:text-accent-700">
                  support@grandhr.in
                </a>{' '}
                from your admin address.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

export default AccountDeletion;
