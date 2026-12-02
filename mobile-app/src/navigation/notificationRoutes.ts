/**
 * Where a notification should take the user. Notifications (in-app and push)
 * carry the web path they point at, e.g. '/employee/attendance' or
 * '/hr/leaves'; this maps that path onto the mobile screens of whichever tab
 * navigator is mounted. Pure: no React Native imports, so it can be tested
 * on its own.
 */

export type NavigatorKind = 'admin' | 'employee';

export interface NavTarget {
  /** A tab of the mounted navigator. */
  name: string;
  /** Nested navigation into that tab's stack, if any, with the screen's own params. */
  params?: { screen: string; initial?: boolean; params?: Record<string, string> };
}

/** Which navigator is mounted, from the root navigator's route names. */
export function navigatorKindFor(routeNames: readonly string[] | undefined | null): NavigatorKind | null {
  if (!routeNames) return null;
  if (routeNames.includes('Dashboard')) return 'admin';
  if (routeNames.includes('Home')) return 'employee';
  return null; // signed out (auth stack)
}

/** A screen inside a tab's stack, kept on top of the stack's first screen so Back works. */
const inStack = (tab: string, screen: string, params?: Record<string, string>): NavTarget => ({
  name: tab,
  params: { screen, initial: false, ...(params ? { params } : {}) },
});
/** A stack's first screen (no `initial: false`: that would stack it on itself). */
const stackRoot = (tab: string, screen: string): NavTarget => ({ name: tab, params: { screen } });
const tab = (name: string): NavTarget => ({ name });

/** Path segments of a link as written; tolerates full URLs, query strings and hashes. */
function rawSegmentsOf(link: string | null | undefined): string[] {
  if (!link) return [];
  const path = String(link)
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '')
    .split(/[?#]/)[0];
  return path.split('/').filter(Boolean);
}

const any = (segs: string[], ...names: string[]) => segs.some((s) => names.includes(s));

const TICKET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The ticket in a support link ('/hr/support/<id>' for staff,
 * '/employee/support/<id>' for employees), as the Support screen's params.
 * Ids keep their case; anything that doesn't look like an id is ignored.
 */
function supportParams(raw: string[]): { ticketId: string } | undefined {
  const i = raw.findIndex((s) => s.toLowerCase() === 'support');
  const id = i >= 0 ? raw[i + 1] : undefined;
  return id && TICKET_ID.test(id) ? { ticketId: id } : undefined;
}

function employeeTarget(segs: string[], raw: string[], type: string): NavTarget | null {
  const hr = segs[0] === 'hr';
  if (segs.length > 0) {
    if (any(segs, 'attendance', 'regularization')) return inStack('Home', 'Attendance');
    if (any(segs, 'leaves', 'leave')) return hr ? null : stackRoot('Leaves', 'LeaveStatusMain');
    if (any(segs, 'salary', 'payroll', 'payslip', 'payslips', 'salary-slip')) return tab('Salary');
    if (any(segs, 'documents', 'document')) return inStack('Home', 'Documents');
    if (any(segs, 'support')) return inStack('Home', 'Support', supportParams(raw));
    if (any(segs, 'security', 'settings')) return stackRoot('More', 'SettingsMain');
    if (any(segs, 'org-chart')) return inStack('Home', 'OrgChart');
    if (any(segs, 'holidays')) return inStack('Home', 'Holidays');
    if (any(segs, 'profile')) return tab('Profile');
    return null;
  }
  // No link: fall back to the notification type.
  if (type.includes('LEAVE')) return stackRoot('Leaves', 'LeaveStatusMain');
  if (type.includes('ATTEND')) return inStack('Home', 'Attendance');
  if (type.includes('PAYROLL') || type.includes('SALARY')) return tab('Salary');
  return null;
}

function adminTarget(segs: string[], raw: string[]): NavTarget | null {
  if (segs.length === 0) return null;
  const hr = segs[0] === 'hr';
  // HR's attendance page is where punch-fix requests are approved.
  if (any(segs, 'regularization') || (hr && any(segs, 'attendance'))) return inStack('Leaves', 'PunchFixes');
  if (any(segs, 'attendance')) return inStack('Dashboard', 'Attendance');
  // /hr/leaves is the approval queue; /employee/leaves is the person's own leave.
  if (any(segs, 'leaves', 'leave')) return hr ? stackRoot('Leaves', 'LeaveRequests') : inStack('Leaves', 'MyLeaves');
  if (hr && any(segs, 'payroll')) return inStack('Dashboard', 'Payroll');
  if (any(segs, 'salary', 'payroll', 'payslip', 'payslips', 'salary-slip')) return inStack('More', 'SalarySlip');
  if (any(segs, 'documents', 'document')) return inStack('More', 'Documents');
  if (any(segs, 'support')) return inStack('Dashboard', 'Support', supportParams(raw));
  if (any(segs, 'security', 'settings')) return stackRoot('More', 'SettingsMain');
  if (any(segs, 'org-chart')) return inStack('Dashboard', 'OrgChart');
  if (any(segs, 'holidays')) return inStack('Dashboard', 'Holidays');
  if (any(segs, 'employees', 'team')) return tab('Employees');
  if (any(segs, 'profile')) return tab('Profile');
  return null;
}

/**
 * The screen for a notification in the given navigator, or null when the app
 * has no matching screen (the tap then just marks it read).
 */
export function targetForNotification(
  link: string | null | undefined,
  type: string | null | undefined,
  kind: NavigatorKind,
): NavTarget | null {
  const raw = rawSegmentsOf(link);
  const segs = raw.map((s) => s.toLowerCase());
  return kind === 'admin' ? adminTarget(segs, raw) : employeeTarget(segs, raw, String(type ?? '').toUpperCase());
}
