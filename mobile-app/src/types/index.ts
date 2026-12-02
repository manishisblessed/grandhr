export type UserRole = 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE';

export interface User {
  id: string;
  email: string;
  name?: string;
  role: UserRole;
  companyId?: string;
  isActive: boolean;
  lastLogin?: string;
  employee?: Employee;
}

export interface Employee {
  id: string;
  userId: string;
  companyId: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  dateOfBirth?: string;
  gender?: string;
  maritalStatus?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  joiningDate?: string;
  departmentId?: string;
  designationId?: string;
  managerId?: string;
  salary?: number;
  employmentStatus?: string;
  isActive: boolean;
  department?: { id: string; name: string };
  designation?: { id: string; name: string };
}

export interface Leave {
  id: string;
  employeeId: string;
  type: LeaveType;
  durationType: 'FULL_DAY' | 'HALF_DAY' | 'HOURLY';
  startDate: string;
  endDate: string;
  days: number;
  hours?: number;
  reason: string;
  status: LeaveStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectedReason?: string;
  createdAt: string;
  employee?: Employee;
}

export type LeaveType = 'CASUAL_LEAVE' | 'SICK_LEAVE' | 'EARNED_LEAVE' | 'MATERNITY_LEAVE' | 'PATERNITY_LEAVE' | 'COMP_OFF' | 'LOP';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface LeaveBalance {
  leaveType: LeaveType;
  accrued: number;
  used: number;
  balance: number;
  carryForward: number;
}

/** GET /leaves/balance as the server sends it (see utils/leave.ts to normalise). */
export interface LeaveBalanceResponse {
  year: number;
  totalUsed?: number;
  /** `total` = accrued + carried forward; `remaining` = what can still be taken. */
  balances: Partial<Record<LeaveType, { total: number; used: number; remaining: number }>>;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface Attendance {
  id: string;
  employeeId: string;
  date: string;
  clockIn?: string;
  clockOut?: string;
  totalHours?: number;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'ON_LEAVE';
  isLate: boolean;
  lateMinutes?: number;
  notes?: string;
}

export type PunchFixStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** An attendance regularization ("punch fix") request. */
export interface PunchFix {
  id: string;
  employeeId: string;
  date: string;
  clockIn?: string | null;
  clockOut?: string | null;
  reason: string;
  status: PunchFixStatus;
  approvedAt?: string | null;
  rejectedReason?: string | null;
  createdAt: string;
  employee?: { id: string; firstName: string; lastName: string; employeeId: string } | null;
  attendance?: { id: string; status: string; clockIn?: string | null; clockOut?: string | null } | null;
}

export interface OrgChartPerson {
  id: string;
  name: string;
  employeeId: string;
  managerId: string | null;
  designation: string | null;
  department: string | null;
  departmentId: string | null;
  role: UserRole;
}

/**
 * One employee's pay for a month. Generated rows are on a gross basis
 * (baseSalary = gross pay, deductions = total deductions); read amounts
 * through utils/payroll.ts rather than adding columns up.
 */
export interface Payroll {
  id: string;
  employeeId: string;
  month: number;
  year: number;
  baseSalary: number;
  allowances: number;
  deductions: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  tax: number;
  netSalary: number;
  paidDate?: string | null;
  status: PayrollStatus;
  isLocked?: boolean;
  lockedAt?: string | null;
  notes?: string | null;
  /** Days present that month. */
  attendanceDays?: number | null;
  leaveDays?: number | null;
  /** Unpaid days (HR-marked absent + approved loss-of-pay leave). */
  lopDays?: number | null;
  payslipUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  employee?: Pick<Employee, 'id' | 'firstName' | 'lastName' | 'employeeId'> & {
    designation?: { name?: string } | null;
  };
}

/** The server defaults new rows to PENDING; older clients knew DRAFT. */
export type PayrollStatus = 'PENDING' | 'DRAFT' | 'PROCESSED' | 'PAID' | 'CANCELLED' | (string & {});

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  /** Web path the notification points at, e.g. '/employee/attendance'. */
  link?: string | null;
  createdAt: string;
}

export interface Holiday {
  id: string;
  name: string;
  /** Calendar day stored at UTC midnight: read it with `date.slice(0, 10)`. */
  date: string;
  isRecurring: boolean;
  locationId?: string | null;
}

/** GET /dashboard/admin */
export interface AdminDashboard {
  stats: {
    totalEmployees: number;
    activeEmployees: number;
    /** For a manager: their direct reports' pending requests only. */
    pendingLeaves: number;
    /** People who clocked in today (present, late or half day). */
    todayAttendance: number;
    /** Payroll records generated for the current month; null for managers (no payroll access). */
    monthlyPayrolls: number | null;
    /** What this month's payrolls add up to (net, rupees). Null for managers; absent on older servers. */
    monthlyPayrollTotal?: number | null;
    /** Managers only: active people who report to them. */
    teamSize?: number;
  };
  departmentStats: { departmentId: string | null; name: string; count: number }[];
  leaveStats: { status: LeaveStatus; count: number }[];
  /** Last 7 company-local days, oldest first. `date` is absent on older servers. */
  attendanceTrend: { day: string; date?: string; present: number }[];
  recentEmployees: Employee[];
}

/** GET /dashboard/employee */
export interface EmployeeDashboard {
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    employeeId: string;
    designationId?: string | null;
    departmentId?: string | null;
  };
  stats: {
    pendingLeaves: number;
    approvedLeaves: number;
    /** Days present (incl. late / half day) this month. */
    totalWorkDays: number;
    /** Days this month with any attendance record (newer servers). */
    recordedDays?: number;
    totalHours: number;
  };
  todayAttendance: Attendance | null;
  recentPayrolls: Payroll[];
  /** Approved leave that hasn't ended yet. */
  upcomingLeaves: Leave[];
}

export interface ApiResponse<T> {
  data: T;
  message?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}
