import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const DEFAULT_TITLE = 'GrandHR — Modern HR Platform for Growing Teams';

// Route → tab title. Exact path match first, then longest matching prefix,
// then the default landing title.
const TITLES = {
  // Auth
  '/login': 'Employee login',
  '/register': 'Registration',
  '/hr/login': 'HR login',
  '/hr/company-onboarding': 'Create your company',
  '/forgot-password': 'Forgot password',
  '/forgot-username': 'Forgot username',
  '/reset-password': 'Reset password',

  // HR / admin
  '/hr/dashboard': 'HR dashboard',
  '/hr/employees': 'Employees',
  '/hr/recruitment': 'Recruitment',
  '/hr/organization': 'Organization',
  '/hr/org-chart': 'Org chart',
  '/hr/statutory': 'Statutory settings',
  '/hr/leaves': 'Leave requests',
  '/hr/attendance': 'Attendance',
  '/hr/payroll': 'Payroll',
  '/hr/reports': 'Reports',
  '/hr/security': 'Security settings',
  '/hr/mobile-app': 'Mobile app',
  '/hr/automation': 'Automation',
  '/hr/support': 'Support',
  '/hr/notifications': 'Notifications',
  '/hr/templates': 'Template Studio',
  '/hr/email-studio': 'Email Studio',
  '/hr/salary-slip': 'Salary slip',
  '/hr/offer-letter': 'Offer letter',
  '/hr/appointment-letter': 'Appointment letter',
  '/hr/increment-letter': 'Increment letter',
  '/hr/termination-letter': 'Termination letter',
  '/hr/relieving-letter': 'Relieving letter',
  '/hr/warning-letter': 'Warning letter',
  '/hr/experience-letter': 'Experience letter',

  // Employee self-service
  '/employee/dashboard': 'My dashboard',
  '/employee/notifications': 'Notifications',
  '/employee/id-card': 'ID card',
  '/employee/documents': 'My documents',
  '/employee/profile': 'My profile',
  '/employee/attendance': 'My attendance',
  '/employee/leaves': 'My leaves',
  '/employee/salary': 'My salary',
  '/employee/mobile-app': 'Mobile app',
  '/employee/org-chart': 'Org chart',
  '/employee/support': 'Support',

  '/super-admin': 'Super admin',

  // Public pages
  '/solutions': 'Solutions',
  '/features': 'Features',
  '/pricing': 'Pricing',
  '/about': 'About',
  '/contact': 'Contact',
  '/help-center': 'Help center',
  '/privacy-policy': 'Privacy policy',
  '/terms-of-service': 'Terms of service',
  '/account-deletion': 'Account deletion',
  '/trust': 'Trust & security',
  '/resources': 'Resources',
};

function titleFor(pathname) {
  if (pathname === '/') return DEFAULT_TITLE;
  const exact = TITLES[pathname];
  if (exact) return `${exact} · GrandHR`;
  // Prefix match covers nested/unknown sub-paths (e.g. trailing slashes).
  let best = '';
  for (const path of Object.keys(TITLES)) {
    if (pathname.startsWith(`${path}/`) && path.length > best.length) best = path;
  }
  return best ? `${TITLES[best]} · GrandHR` : DEFAULT_TITLE;
}

/** Keeps document.title in sync with the current route. Renders nothing. */
export function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = titleFor(pathname);
  }, [pathname]);
  return null;
}
