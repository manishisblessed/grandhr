import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import prisma from '../lib/prisma';
import {
  approvalScope,
  approvalScopeEmployeeWhere,
  canDecideOwnRequest,
  companyWhere,
  employeeCompanyWhere,
  inApprovalScope,
  ownsCompany,
} from '../utils/scope';
import { clampLimit } from '../utils/pagination';
import { AttendanceService } from '../modules/attendance/services/attendance.service';
import { DEFAULT_TIMEZONE, dateOnlyKeyInTz, dateRangeInTz, dayWindowInTz } from '../utils/time';
import { createNotificationHelper } from './notification.controller';

/** Timezone of the calling HR user's company (falls back to the default). */
async function requestTimezone(req: AuthRequest): Promise<string> {
  if (!req.companyId) return DEFAULT_TIMEZONE;
  const company = await prisma.company.findUnique({
    where: { id: req.companyId },
    select: { timezone: true },
  });
  return company?.timezone || DEFAULT_TIMEZONE;
}

const calculateHours = (clockIn: Date, clockOut: Date, breakDuration: number = 0): number => {
  const diffMs = clockOut.getTime() - clockIn.getTime();
  const diffHours = diffMs / (1000 * 60 * 60);
  return Math.max(0, diffHours - breakDuration / 60);
};

export const clockIn = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // Delegate to the shift-aware engine: applies grace period + late detection
    // based on the employee's assigned shift.
    const attendance = await AttendanceService.punchIn(user.employee.id);

    res.json({
      message: 'Clocked in successfully',
      attendance,
    });
  } catch (error: any) {
    const msg = error?.message || 'Failed to clock in';
    const status = /already/i.test(msg) ? 400 : 500;
    res.status(status).json({ message: msg });
  }
};

export const clockOut = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { breakDuration = 0 } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // Delegate to the engine: computes hours + early-departure vs the shift.
    const updatedAttendance = await AttendanceService.punchOut(
      user.employee.id,
      Number(breakDuration) || 0,
    );

    res.json({
      message: 'Clocked out successfully',
      attendance: updatedAttendance,
    });
  } catch (error: any) {
    const msg = error?.message || 'Failed to clock out';
    const status = /clock in first|already/i.test(msg) ? 400 : 500;
    res.status(status).json({ message: msg });
  }
};

export const getMyAttendance = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { startDate, endDate, page = '1', limit = '30' } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = clampLimit(limit);
    const skip = (pageNum - 1) * limitNum;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const where: any = {
      employeeId: user.employee.id,
    };

    // Dates are company-local calendar days, both ends included.
    const range = dateRangeInTz(startDate, endDate, await requestTimezone(req));
    if (!range) return res.status(400).json({ message: 'startDate and endDate must be dates (YYYY-MM-DD)' });
    if (range.gte || range.lt) where.date = range;

    const [attendances, total] = await Promise.all([
      prisma.attendance.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { date: 'desc' },
      }),
      prisma.attendance.count({ where }),
    ]);

    res.json({
      attendances,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch attendance' });
  }
};

export const getAttendance = async (req: AuthRequest, res: Response) => {
  try {
    const { employeeId } = req.params;
    const { startDate, endDate, page = '1', limit = '30' } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = clampLimit(limit);
    const skip = (pageNum - 1) * limitNum;

    // Constrain to the target employee AND the caller's company, so one company
    // cannot read another company's attendance by guessing an employee id.
    const where: any = { employeeId, ...employeeCompanyWhere(req) };

    // Dates are company-local calendar days, both ends included.
    const range = dateRangeInTz(startDate, endDate, await requestTimezone(req));
    if (!range) return res.status(400).json({ message: 'startDate and endDate must be dates (YYYY-MM-DD)' });
    if (range.gte || range.lt) where.date = range;

    const [attendances, total] = await Promise.all([
      prisma.attendance.findMany({
        where,
        skip,
        take: limitNum,
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeId: true,
            },
          },
        },
        orderBy: { date: 'desc' },
      }),
      prisma.attendance.count({ where }),
    ]);

    res.json({
      attendances,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch attendance' });
  }
};

export const getAttendanceByDate = async (req: AuthRequest, res: Response) => {
  try {
    const { date } = req.params;
    // Match the whole company-local day, so rows keyed at local midnight and
    // legacy rows keyed at server-local midnight are both found.
    const tz = await requestTimezone(req);
    const window = dayWindowInTz(dateOnlyKeyInTz(date, tz), tz);

    const where: any = {
      date: { gte: window.start, lt: window.end },
      ...employeeCompanyWhere(req),
    };

    const attendances = await prisma.attendance.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            designation: true,
          },
        },
      },
      orderBy: {
        employee: {
          firstName: 'asc',
        },
      },
    });

    res.json({ attendances });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch attendance' });
  }
};

/**
 * POST /api/attendance/mark
 * HR-only. Upserts an attendance record for an employee on a given date.
 * Useful when an employee forgot to clock in or HR is back-filling a day.
 */
export const markAttendance = async (req: AuthRequest, res: Response) => {
  try {
    const { employeeId, date, status, clockIn, clockOut, notes, breakDuration = 0 } = req.body || {};

    if (!employeeId || !date) {
      return res.status(400).json({ message: 'employeeId and date are required' });
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { company: { select: { timezone: true } } },
    });
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    if (!ownsCompany(req, employee.companyId)) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const tz = employee.company?.timezone || DEFAULT_TIMEZONE;
    const target = dateOnlyKeyInTz(date, tz);
    const window = dayWindowInTz(target, tz);

    let totalHours: number | undefined;
    if (clockIn && clockOut) {
      totalHours = calculateHours(new Date(clockIn), new Date(clockOut), Number(breakDuration) || 0);
    }

    const common = {
      clockIn: clockIn ? new Date(clockIn) : undefined,
      clockOut: clockOut ? new Date(clockOut) : undefined,
      totalHours,
      notes,
      approvedBy: req.userId,
      approvedAt: new Date(),
    };
    const employeeInclude = {
      employee: {
        select: { id: true, firstName: true, lastName: true, employeeId: true },
      },
    };

    // Window lookup instead of an exact-key upsert, so a legacy row keyed at
    // server-local midnight is updated rather than duplicated.
    const existing = await prisma.attendance.findFirst({
      where: { employeeId, date: { gte: window.start, lt: window.end } },
    });

    const attendance = existing
      ? await prisma.attendance.update({
          where: { id: existing.id },
          data: {
            ...common,
            status: status || undefined,
            breakDuration: breakDuration !== undefined ? Number(breakDuration) : undefined,
          },
          include: employeeInclude,
        })
      : await prisma.attendance.create({
          data: {
            ...common,
            employeeId,
            date: target,
            status: status || 'PRESENT',
            breakDuration: Number(breakDuration) || 0,
          },
          include: employeeInclude,
        });

    res.json({ message: 'Attendance saved', attendance });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to mark attendance' });
  }
};

/**
 * GET /api/attendance/summary?employeeId&month&year
 * Returns (and refreshes) an employee's monthly attendance summary.
 */
export const getMonthlySummary = async (req: AuthRequest, res: Response) => {
  try {
    const employeeId = req.query.employeeId as string;
    const month = parseInt(req.query.month as string);
    const year = parseInt(req.query.year as string);
    if (!employeeId || !month || !year) {
      return res.status(400).json({ message: 'employeeId, month and year are required' });
    }

    // Ownership: the employee must belong to the caller's company.
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { companyId: true },
    });
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (req.companyId && employee.companyId !== req.companyId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const summary = await AttendanceService.getMonthlySummary(employeeId, month, year);
    res.json({ summary });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch summary' });
  }
};

/**
 * POST /api/attendance/summary/generate  { month, year }
 * HR-only. Builds/refreshes monthly summaries for every active employee in the
 * company. This is the input payroll consumes for attendance pro-rating.
 */
export const generateMonthlySummaries = async (req: AuthRequest, res: Response) => {
  try {
    const { month, year } = req.body || {};
    if (!month || !year) {
      return res.status(400).json({ message: 'month and year are required' });
    }

    const employees = await prisma.employee.findMany({
      where: {
        isActive: true,
        ...(req.companyId ? { companyId: req.companyId } : {}),
      },
      select: { id: true },
    });

    let generated = 0;
    for (const emp of employees) {
      await AttendanceService.getMonthlySummary(emp.id, Number(month), Number(year));
      generated++;
    }

    res.json({ message: `Generated ${generated} attendance summaries`, count: generated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to generate summaries' });
  }
};

const updateAttendanceSchema = z.object({
  status: z.string().optional(),
  notes: z.string().optional(),
  clockIn: z.string().optional(),
  clockOut: z.string().optional(),
}).strict();

export const updateAttendance = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const parsed = updateAttendanceSchema.parse(req.body);

    // Verify the attendance record belongs to the same company
    const existing = await prisma.attendance.findUnique({
      where: { id },
      include: { employee: { select: { companyId: true } } },
    });
    if (!existing) {
      return res.status(404).json({ message: 'Attendance record not found' });
    }
    if (req.companyId && existing.employee?.companyId !== req.companyId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const updateData: any = {};
    if (parsed.status !== undefined) updateData.status = parsed.status;
    if (parsed.notes !== undefined) updateData.notes = parsed.notes;
    if (parsed.clockIn) updateData.clockIn = new Date(parsed.clockIn);
    if (parsed.clockOut) updateData.clockOut = new Date(parsed.clockOut);

    // Recalculate hours if clock in/out changed
    const effectiveClockIn = updateData.clockIn || existing.clockIn;
    const effectiveClockOut = updateData.clockOut || existing.clockOut;
    if (effectiveClockIn && effectiveClockOut) {
      updateData.totalHours = calculateHours(
        new Date(effectiveClockIn),
        new Date(effectiveClockOut),
        existing.breakDuration || 0
      );
    }

    const attendance = await prisma.attendance.update({
      where: { id },
      data: updateData,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
          },
        },
      },
    });

    res.json({
      message: 'Attendance updated successfully',
      attendance,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to update attendance' });
  }
};

// ---------------------------------------------------------------------------
// Attendance regularization (P4): an employee asks to fix a missed/incorrect
// punch; HR approves, which applies the corrected times to the attendance row
// (creating it when the day had none).
// ---------------------------------------------------------------------------

const dayLabel = (date: Date, tz: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).format(date);

/** Tell the employee's manager and the company's HR/admins about a new punch-fix request. */
async function notifyRegularizationApprovers(
  employee: { companyId: string | null; managerId: string | null; firstName: string; lastName: string },
  requesterUserId: string,
  label: string,
) {
  if (!employee.companyId) return;
  const recipients = new Set<string>();
  if (employee.managerId) {
    const manager = await prisma.employee.findUnique({
      where: { id: employee.managerId },
      select: { userId: true },
    });
    if (manager?.userId) recipients.add(manager.userId);
  }
  const approvers = await prisma.user.findMany({
    where: { companyId: employee.companyId, role: { in: ['COMPANY_ADMIN', 'HR'] as const }, isActive: true },
    select: { id: true },
  });
  approvers.forEach((u) => recipients.add(u.id));
  recipients.delete(requesterUserId);

  for (const userId of recipients) {
    await createNotificationHelper(
      userId,
      'Punch-fix request',
      `${employee.firstName} ${employee.lastName} asked to correct their attendance for ${label}.`,
      'ATTENDANCE',
      '/hr/attendance',
    );
  }
}

const regularizationSchema = z.object({
  date: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'),
  clockIn: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid clock-in').optional(),
  clockOut: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid clock-out').optional(),
  reason: z.string().trim().min(3).max(500),
});

export const requestRegularization = async (req: AuthRequest, res: Response) => {
  try {
    const data = regularizationSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { id: req.userId! },
      include: { employee: true },
    });
    const employee = user?.employee;
    if (!employee) return res.status(404).json({ message: 'Employee profile not found' });

    const tz = await requestTimezone(req);
    const dateKey = dateOnlyKeyInTz(data.date, tz);
    if (dateKey.getTime() > Date.now()) {
      return res.status(400).json({ message: 'Cannot regularize a future date' });
    }
    const clockIn = data.clockIn ? new Date(data.clockIn) : undefined;
    const clockOut = data.clockOut ? new Date(data.clockOut) : undefined;
    if (!clockIn && !clockOut) {
      return res.status(400).json({ message: 'Provide a corrected clock-in and/or clock-out time' });
    }
    if (clockIn && clockOut && clockOut <= clockIn) {
      return res.status(400).json({ message: 'Clock-out must be after clock-in' });
    }

    const pending = await prisma.attendanceRegularization.findFirst({
      where: { employeeId: employee.id, date: dateKey, status: 'PENDING' },
    });
    if (pending) {
      return res.status(400).json({ message: 'A regularization request for this date is already pending' });
    }

    const regularization = await prisma.attendanceRegularization.create({
      data: { employeeId: employee.id, date: dateKey, clockIn, clockOut, reason: data.reason },
    });

    // Link to the existing attendance row (the FK lives on Attendance).
    const attendance = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId: employee.id, date: dateKey } },
    });
    if (attendance && !attendance.regularizationId) {
      await prisma.attendance.update({
        where: { id: attendance.id },
        data: { regularizationId: regularization.id },
      });
    }

    try {
      await notifyRegularizationApprovers(employee, req.userId!, dayLabel(dateKey, tz));
    } catch (err) {
      console.warn('[attendance] punch-fix notification failed:', err);
    }

    res.status(201).json({ message: 'Regularization request submitted', regularization });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to submit regularization request' });
  }
};

export const getMyRegularizations = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId! },
      include: { employee: { select: { id: true } } },
    });
    if (!user?.employee) return res.status(404).json({ message: 'Employee profile not found' });
    const requests = await prisma.attendanceRegularization.findMany({
      where: { employeeId: user.employee.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ requests });
  } catch {
    res.status(500).json({ message: 'Failed to load regularization requests' });
  }
};

export const listRegularizations = async (req: AuthRequest, res: Response) => {
  try {
    const { status = 'PENDING' } = req.query;
    // AttendanceRegularization has no employee relation, so a nested
    // employee.companyId filter is rejected by Prisma: scope by employee ids.
    // A manager's queue holds their team only.
    const employees = await prisma.employee.findMany({
      where: { ...companyWhere(req), ...approvalScopeEmployeeWhere(await approvalScope(req)) },
      select: { id: true, firstName: true, lastName: true, employeeId: true },
    });
    if (employees.length === 0) return res.json({ requests: [] });
    const byId = new Map(employees.map((e) => [e.id, e]));
    const requests = await prisma.attendanceRegularization.findMany({
      where: {
        ...(status && status !== 'ALL' ? { status: String(status) } : {}),
        employeeId: { in: [...byId.keys()] },
      },
      include: {
        attendance: { select: { id: true, status: true, clockIn: true, clockOut: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({
      requests: requests.map((r) => ({ ...r, employee: byId.get(r.employeeId) || null })),
    });
  } catch {
    res.status(500).json({ message: 'Failed to load regularization requests' });
  }
};

export const processRegularizationRequest = async (req: AuthRequest, res: Response) => {
  try {
    const { action, rejectedReason } = z.object({
      action: z.enum(['APPROVE', 'REJECT']),
      rejectedReason: z.string().trim().max(500).optional(),
    }).parse(req.body);

    const regularization = await prisma.attendanceRegularization.findFirst({
      where: { id: req.params.id },
    });
    if (!regularization) return res.status(404).json({ message: 'Regularization request not found' });
    // Tenant check via the owning employee.
    const employee = await prisma.employee.findFirst({
      where: { id: regularization.employeeId, ...(req.companyId ? { companyId: req.companyId } : {}) },
    });
    if (!employee) return res.status(404).json({ message: 'Regularization request not found' });
    if (regularization.status !== 'PENDING') {
      return res.status(400).json({ message: `Request is already ${regularization.status.toLowerCase()}` });
    }
    if (employee.userId === req.userId && !canDecideOwnRequest(req)) {
      return res.status(403).json({
        message: "You can't approve or reject your own punch fix. A company admin will review it.",
      });
    }
    if (!inApprovalScope(await approvalScope(req), employee)) {
      return res.status(403).json({ message: 'You can only approve punch fixes for your own team.' });
    }

    const label = dayLabel(regularization.date, await requestTimezone(req));
    const notifyEmployee = async (title: string, message: string) => {
      try {
        await createNotificationHelper(employee.userId, title, message, 'ATTENDANCE', '/employee/attendance');
      } catch (err) {
        console.warn('[attendance] punch-fix decision notification failed:', err);
      }
    };

    if (action === 'REJECT') {
      const updated = await prisma.attendanceRegularization.update({
        where: { id: regularization.id },
        data: { status: 'REJECTED', rejectedReason: rejectedReason || null, approvedBy: req.userId || null },
      });
      await notifyEmployee(
        'Punch fix rejected',
        `Your attendance correction for ${label} was rejected${rejectedReason ? `: ${rejectedReason}` : '.'}`,
      );
      return res.json({ message: 'Regularization rejected', regularization: updated });
    }

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceRegularization.update({
        where: { id: regularization.id },
        data: { status: 'APPROVED', approvedBy: req.userId || null, approvedAt: new Date() },
      });

      const existing = await tx.attendance.findUnique({
        where: { employeeId_date: { employeeId: regularization.employeeId, date: regularization.date } },
      });
      const clockIn = regularization.clockIn || existing?.clockIn || null;
      const clockOut = regularization.clockOut || existing?.clockOut || null;
      const totalHours = clockIn && clockOut ? calculateHours(clockIn, clockOut, existing?.breakDuration || 0) : undefined;

      if (existing) {
        await tx.attendance.update({
          where: { id: existing.id },
          data: {
            clockIn,
            clockOut,
            ...(totalHours !== undefined ? { totalHours } : {}),
            status: 'PRESENT',
            regularizationId: regularization.id,
            approvedBy: req.userId || null,
            approvedAt: new Date(),
            notes: existing.notes ? `${existing.notes}\nRegularized: ${regularization.reason}` : `Regularized: ${regularization.reason}`,
          },
        });
      } else {
        await tx.attendance.create({
          data: {
            employeeId: regularization.employeeId,
            date: regularization.date,
            clockIn,
            clockOut,
            ...(totalHours !== undefined ? { totalHours } : {}),
            status: 'PRESENT',
            regularizationId: regularization.id,
            approvedBy: req.userId || null,
            approvedAt: new Date(),
            notes: `Regularized: ${regularization.reason}`,
          },
        });
      }
      return updated;
    });

    await notifyEmployee('Punch fix approved', `Your attendance for ${label} has been corrected.`);
    res.json({ message: 'Regularization approved — attendance updated', regularization: result });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to process regularization request' });
  }
};

