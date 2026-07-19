import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { employeeCompanyWhere } from '../utils/scope';
import { AttendanceService } from '../modules/attendance/services/attendance.service';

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
    const limitNum = parseInt(limit as string);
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

    if (startDate && endDate) {
      where.date = {
        gte: new Date(startDate as string),
        lte: new Date(endDate as string),
      };
    }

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
    const limitNum = parseInt(limit as string);
    const skip = (pageNum - 1) * limitNum;

    // Constrain to the target employee AND the caller's company, so one company
    // cannot read another company's attendance by guessing an employee id.
    const where: any = { employeeId, ...employeeCompanyWhere(req) };

    if (startDate && endDate) {
      where.date = {
        gte: new Date(startDate as string),
        lte: new Date(endDate as string),
      };
    }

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
    const targetDate = new Date(date);
    targetDate.setHours(0, 0, 0, 0);

    const where: any = { date: targetDate };
    if (req.companyId) {
      where.employee = { companyId: req.companyId };
    }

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

    const target = new Date(date);
    target.setHours(0, 0, 0, 0);

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    if (req.companyId && employee.companyId !== req.companyId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    let totalHours: number | undefined;
    if (clockIn && clockOut) {
      totalHours = calculateHours(new Date(clockIn), new Date(clockOut), Number(breakDuration) || 0);
    }

    const attendance = await prisma.attendance.upsert({
      where: { employeeId_date: { employeeId, date: target } },
      create: {
        employeeId,
        date: target,
        status: status || 'PRESENT',
        clockIn: clockIn ? new Date(clockIn) : undefined,
        clockOut: clockOut ? new Date(clockOut) : undefined,
        breakDuration: Number(breakDuration) || 0,
        totalHours,
        notes,
        approvedBy: req.userId,
        approvedAt: new Date(),
      },
      update: {
        status: status || undefined,
        clockIn: clockIn ? new Date(clockIn) : undefined,
        clockOut: clockOut ? new Date(clockOut) : undefined,
        breakDuration: breakDuration !== undefined ? Number(breakDuration) : undefined,
        totalHours,
        notes,
        approvedBy: req.userId,
        approvedAt: new Date(),
      },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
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

