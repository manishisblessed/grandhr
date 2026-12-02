import { Response } from 'express';
import { AttendanceStatus } from '@prisma/client';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma, { toNumber } from '../lib/prisma';
import { getRolePermissions } from '../config/permissions';
import { approvalScope, companyWhere, employeeCompanyWhere } from '../utils/scope';
import {
  DEFAULT_TIMEZONE,
  dayWindowInTz,
  monthWindowInTz,
  startOfDayInTz,
  wallClockInTz,
  weekdayInTz,
} from '../utils/time';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Statuses that count as "came to work" on dashboards. */
const PRESENT_STATUSES: AttendanceStatus[] = ['PRESENT', 'LATE', 'HALF_DAY'];

/** 'YYYY-MM-DD' of the company-local calendar day containing the instant. */
function localDayKey(date: Date, tz: string): string {
  const w = wallClockInTz(date, tz);
  return `${w.year}-${String(w.month).padStart(2, '0')}-${String(w.day).padStart(2, '0')}`;
}

/**
 * The last `count` company-local days ending today, oldest first. Steps back
 * from local noon so a 23h/25h DST day can't skip or repeat a calendar day.
 */
function lastLocalDays(now: Date, tz: string, count: number) {
  const noon = dayWindowInTz(now, tz).start.getTime() + 12 * 60 * 60 * 1000;
  return Array.from({ length: count }, (_, i) => {
    const instant = new Date(noon - (count - 1 - i) * DAY_MS);
    return { instant, date: localDayKey(instant, tz), day: WEEKDAY_SHORT[weekdayInTz(instant, tz)] };
  });
}

async function companyTimezone(companyId: string | null | undefined): Promise<string> {
  if (!companyId) return DEFAULT_TIMEZONE;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { timezone: true } });
  return company?.timezone || DEFAULT_TIMEZONE;
}

export const getAdminDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const today = new Date();

    const companyFilter = companyWhere(req);
    const employeeRelationFilter = employeeCompanyWhere(req);

    // "Today", "this month" and the 7-day trend are company-local. Attendance
    // rows are stored at local midnight (IST midnight is 18:30 UTC the day
    // before), so server-local dates put every count in the wrong day.
    const tz = await companyTimezone(req.companyId);
    const todayWindow = dayWindowInTz(today, tz);
    const local = wallClockInTz(today, tz);
    const payrollMonth = { year: local.year, month: local.month, ...employeeRelationFilter };

    // A manager's leave numbers are their team's, matching their approval
    // queue. Company payroll totals are for roles that can see payroll.
    const scope = await approvalScope(req);
    const team = scope.kind === 'team' ? scope.managerEmployeeId : null;
    const leaveFilter = team
      ? { employee: { ...(employeeRelationFilter.employee || {}), managerId: team } }
      : employeeRelationFilter;
    const canSeePayroll = getRolePermissions(req.userRole).includes('PAYROLL_VIEW');

    const [
      totalEmployees,
      activeEmployees,
      pendingLeaves,
      todayAttendance,
      monthlyPayrolls,
      monthlyPayrollSum,
      teamSize,
      recentEmployees,
    ] = await Promise.all([
      prisma.employee.count({ where: companyFilter }),
      prisma.employee.count({ where: { ...companyFilter, isActive: true } }),
      prisma.leave.count({ where: { status: 'PENDING', ...leaveFilter } }),
      prisma.attendance.count({
        where: {
          date: { gte: todayWindow.start, lt: todayWindow.end },
          status: { in: PRESENT_STATUSES },
          ...employeeRelationFilter,
        },
      }),
      canSeePayroll ? prisma.payroll.count({ where: payrollMonth }) : Promise.resolve(null),
      canSeePayroll
        ? prisma.payroll.aggregate({ where: payrollMonth, _sum: { netSalary: true } })
        : Promise.resolve(null),
      team
        ? prisma.employee.count({ where: { ...companyFilter, managerId: team, isActive: true } })
        : Promise.resolve(null),
      prisma.employee.findMany({
        where: companyFilter,
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              email: true,
              role: true,
            },
          },
        },
      }),
    ]);

    // Department-wise employee count
    const departmentStats = await prisma.employee.groupBy({
      by: ['departmentId'],
      where: { ...companyFilter, isActive: true },
      _count: true,
    });

    // Resolve department names so the frontend can label the pie chart.
    const departments = await prisma.department.findMany({
      where: companyFilter,
      select: { id: true, name: true },
    });
    const deptNameById = new Map(departments.map((d) => [d.id, d.name]));

    // Leave status breakdown
    const leaveStats = await prisma.leave.groupBy({
      by: ['status'],
      where: leaveFilter,
      _count: true,
    });

    // People present on each of the last 7 company-local days (today last).
    const trendDays = lastLocalDays(today, tz, 7);
    const trendRows = await prisma.attendance.findMany({
      where: {
        date: { gte: startOfDayInTz(trendDays[0].instant, tz), lt: todayWindow.end },
        status: { in: PRESENT_STATUSES },
        ...employeeRelationFilter,
      },
      select: { date: true },
    });
    const presentByDay = new Map<string, number>();
    for (const row of trendRows) {
      const key = localDayKey(row.date, tz);
      presentByDay.set(key, (presentByDay.get(key) || 0) + 1);
    }
    const attendanceTrend = trendDays.map((d) => ({
      day: d.day,
      date: d.date,
      present: presentByDay.get(d.date) || 0,
    }));

    res.json({
      stats: {
        totalEmployees,
        activeEmployees,
        // A manager's: their team's.
        pendingLeaves,
        todayAttendance,
        // Number of payroll records generated for the current month…
        monthlyPayrolls,
        // …and what they add up to (net pay, rupees). Both null for roles
        // without payroll access (managers).
        monthlyPayrollTotal: monthlyPayrollSum
          ? Math.round(toNumber(monthlyPayrollSum._sum.netSalary) * 100) / 100
          : null,
        // Managers only: active direct reports.
        ...(teamSize != null ? { teamSize } : {}),
      },
      departmentStats: departmentStats.map((d) => ({
        departmentId: d.departmentId || null,
        name: d.departmentId ? deptNameById.get(d.departmentId) || 'Unassigned' : 'Unassigned',
        count: d._count,
      })),
      leaveStats: leaveStats.map((l) => ({
        status: l.status,
        count: l._count,
      })),
      attendanceTrend,
      recentEmployees,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch dashboard data' });
  }
};

export const getEmployeeDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const today = new Date();

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // Company-local "today" and "this month" (rows are keyed at local midnight).
    const tz = await companyTimezone(user.employee.companyId);
    const todayWindow = dayWindowInTz(today, tz);
    const local = wallClockInTz(today, tz);
    const monthWindow = monthWindowInTz(local.year, local.month, tz);

    const [
      pendingLeaves,
      approvedLeaves,
      todayAttendance,
      monthlyAttendance,
      recordedDays,
      recentPayrolls,
      upcomingLeaves,
    ] = await Promise.all([
      prisma.leave.count({
        where: {
          employeeId: user.employee.id,
          status: 'PENDING',
        },
      }),
      prisma.leave.count({
        where: {
          employeeId: user.employee.id,
          status: 'APPROVED',
          startDate: { gte: monthWindow.start, lt: monthWindow.end },
        },
      }),
      // A unique-key lookup on the exact current instant never matched.
      prisma.attendance.findFirst({
        where: {
          employeeId: user.employee.id,
          date: { gte: todayWindow.start, lt: todayWindow.end },
        },
      }),
      prisma.attendance.findMany({
        where: {
          employeeId: user.employee.id,
          date: { gte: monthWindow.start, lt: monthWindow.end },
          status: { in: PRESENT_STATUSES },
        },
      }),
      // Days this month with any attendance record (present, absent, leave…).
      prisma.attendance.count({
        where: {
          employeeId: user.employee.id,
          date: { gte: monthWindow.start, lt: monthWindow.end },
        },
      }),
      prisma.payroll.findMany({
        where: { employeeId: user.employee.id },
        take: 3,
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
      }),
      // Approved leave that hasn't ended yet (includes leave in progress today).
      prisma.leave.findMany({
        where: {
          employeeId: user.employee.id,
          status: 'APPROVED',
          endDate: { gte: todayWindow.start },
        },
        take: 5,
        orderBy: { startDate: 'asc' },
      }),
    ]);

    const totalWorkDays = monthlyAttendance.length;
    const totalHours = monthlyAttendance.reduce((sum, att) => sum + (att.totalHours || 0), 0);

    res.json({
      employee: {
        id: user.employee.id,
        firstName: user.employee.firstName,
        lastName: user.employee.lastName,
        employeeId: user.employee.employeeId,
        designationId: user.employee.designationId,
        departmentId: user.employee.departmentId,
      },
      stats: {
        pendingLeaves,
        approvedLeaves,
        // Days present (incl. late / half day) this company-local month…
        totalWorkDays,
        // …out of the days that have any attendance record.
        recordedDays,
        totalHours: Math.round(totalHours * 100) / 100,
      },
      todayAttendance,
      recentPayrolls,
      upcomingLeaves,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch dashboard data' });
  }
};

