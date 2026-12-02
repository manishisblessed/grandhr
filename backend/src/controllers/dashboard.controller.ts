import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { companyWhere, employeeCompanyWhere } from '../utils/scope';
import { DEFAULT_TIMEZONE, dayWindowInTz } from '../utils/time';

export const getAdminDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const today = new Date();
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const startOfYear = new Date(today.getFullYear(), 0, 1);

    const companyFilter = companyWhere(req);
    const employeeRelationFilter = employeeCompanyWhere(req);

    // "Today" is the company-local day. Attendance rows are stored at local
    // midnight, so an equality match against `new Date()` never hits.
    const company = req.companyId
      ? await prisma.company.findUnique({ where: { id: req.companyId }, select: { timezone: true } })
      : null;
    const todayWindow = dayWindowInTz(today, company?.timezone || DEFAULT_TIMEZONE);

    const [
      totalEmployees,
      activeEmployees,
      pendingLeaves,
      todayAttendance,
      monthlyPayrolls,
      recentEmployees,
    ] = await Promise.all([
      prisma.employee.count({ where: companyFilter }),
      prisma.employee.count({ where: { ...companyFilter, isActive: true } }),
      prisma.leave.count({ where: { status: 'PENDING', ...employeeRelationFilter } }),
      prisma.attendance.count({
        where: {
          date: { gte: todayWindow.start, lt: todayWindow.end },
          status: { in: ['PRESENT', 'LATE', 'HALF_DAY'] },
          ...employeeRelationFilter,
        },
      }),
      prisma.payroll.count({
        where: {
          year: today.getFullYear(),
          month: today.getMonth() + 1,
          ...employeeRelationFilter,
        },
      }),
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
      where: employeeRelationFilter,
      _count: true,
    });

    // Attendance trend for the last 7 days (real present-ish counts per day).
    const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    const trendRows = await prisma.attendance.findMany({
      where: {
        date: { gte: sevenDaysAgo },
        status: { in: ['PRESENT', 'LATE', 'HALF_DAY'] },
        ...employeeRelationFilter,
      },
      select: { date: true },
    });

    const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const buckets = new Map<string, { day: string; present: number }>();
    for (let i = 0; i < 7; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i);
      buckets.set(dayKey(d), {
        day: d.toLocaleDateString('en-US', { weekday: 'short' }),
        present: 0,
      });
    }
    for (const row of trendRows) {
      const b = buckets.get(dayKey(new Date(row.date)));
      if (b) b.present += 1;
    }
    const attendanceTrend = Array.from(buckets.values());

    res.json({
      stats: {
        totalEmployees,
        activeEmployees,
        pendingLeaves,
        todayAttendance,
        monthlyPayrolls,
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
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const [
      pendingLeaves,
      approvedLeaves,
      todayAttendance,
      monthlyAttendance,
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
          startDate: { gte: startOfMonth },
        },
      }),
      prisma.attendance.findUnique({
        where: {
          employeeId_date: {
            employeeId: user.employee.id,
            date: today,
          },
        },
      }),
      prisma.attendance.findMany({
        where: {
          employeeId: user.employee.id,
          date: { gte: startOfMonth },
          status: 'PRESENT',
        },
      }),
      prisma.payroll.findMany({
        where: { employeeId: user.employee.id },
        take: 3,
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
      }),
      prisma.leave.findMany({
        where: {
          employeeId: user.employee.id,
          status: 'APPROVED',
          startDate: { gte: today },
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
        totalWorkDays,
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

