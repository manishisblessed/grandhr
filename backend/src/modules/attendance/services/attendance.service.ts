import { AttendanceStatus } from '@prisma/client';
import prisma from '../../../lib/prisma';
import {
  DEFAULT_TIMEZONE,
  dayWindowInTz,
  startOfDayInTz,
  shiftInstant,
  monthWindowInTz,
  daysInMonth,
} from '../../../utils/time';

export interface AttendanceRuleResult {
  isLate: boolean;
  isEarlyDeparture: boolean;
  lateMinutes: number;
  earlyMinutes: number;
  status: AttendanceStatus;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class AttendanceService {
  /** The timezone all of this employee's calendar-day math happens in. */
  static async employeeTimezone(employeeId: string): Promise<string> {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { company: { select: { timezone: true } } },
    });
    return employee?.company?.timezone || DEFAULT_TIMEZONE;
  }
  /**
   * Calculate hours worked
   */
  static calculateHours(
    clockIn: Date,
    clockOut: Date,
    breakDuration: number = 0
  ): number {
    const diffMs = clockOut.getTime() - clockIn.getTime();
    const diffHours = diffMs / (1000 * 60 * 60);
    return Math.max(0, diffHours - breakDuration / 60);
  }

  /**
   * Apply attendance rules (late/early detection)
   */
  static async applyAttendanceRules(
    employeeId: string,
    clockIn: Date,
    clockOut?: Date,
    shiftId?: string
  ): Promise<AttendanceRuleResult> {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { shift: true, company: { select: { timezone: true } } },
    });

    if (!employee) {
      throw new Error('Employee not found');
    }

    const shift = shiftId
      ? await prisma.shift.findUnique({ where: { id: shiftId } })
      : employee.shift;

    if (!shift) {
      // No shift assigned, default rules
      return {
        isLate: false,
        isEarlyDeparture: false,
        lateMinutes: 0,
        earlyMinutes: 0,
        status: AttendanceStatus.PRESENT,
      };
    }

    // Shift boundaries as real instants on the company-local day of the punch.
    // Anchoring to server-local wall time (setHours) would shift every
    // boundary by the host's UTC offset difference.
    const tz = employee.company?.timezone || DEFAULT_TIMEZONE;
    const shiftStart = shiftInstant(clockIn, shift.startTime, tz);
    const shiftEnd = shiftInstant(clockOut || clockIn, shift.endTime, tz);

    // Check late arrival. Late is simply "after start + grace": an upper bound
    // here would mark very late arrivals as on time.
    const clockInTime = clockIn.getTime();
    const shiftStartTime = shiftStart.getTime();
    const gracePeriodMs = shift.gracePeriod * 60 * 1000;

    const isLate = clockInTime > shiftStartTime + gracePeriodMs;
    const lateMinutes = isLate
      ? Math.floor((clockInTime - shiftStartTime - gracePeriodMs) / (60 * 1000))
      : 0;

    // Check early departure. Same principle: leaving earlier than the
    // threshold is always an early departure, with no lower bound.
    let isEarlyDeparture = false;
    let earlyMinutes = 0;

    if (clockOut) {
      const clockOutTime = clockOut.getTime();
      const shiftEndTime = shiftEnd.getTime();
      const earlyThresholdMs = shift.earlyThreshold * 60 * 1000;

      isEarlyDeparture = clockOutTime < shiftEndTime - earlyThresholdMs;
      earlyMinutes = isEarlyDeparture
        ? Math.floor((shiftEndTime - clockOutTime - earlyThresholdMs) / (60 * 1000))
        : 0;
    }

    // Determine status
    let status: AttendanceStatus = AttendanceStatus.PRESENT;
    if (isLate) {
      status = AttendanceStatus.LATE;
    } else if (isEarlyDeparture) {
      status = AttendanceStatus.EARLY_DEPARTURE;
    }

    return {
      isLate,
      isEarlyDeparture,
      lateMinutes,
      earlyMinutes,
      status,
    };
  }

  /**
   * Punch in
   */
  static async punchIn(
    employeeId: string,
    date: Date = new Date(),
    notes?: string
  ) {
    // Get employee shift + timezone
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { shift: true, company: { select: { timezone: true } } },
    });

    if (!employee) {
      throw new Error('Employee not found');
    }

    const tz = employee.company?.timezone || DEFAULT_TIMEZONE;
    // The row key is company-local midnight. The duplicate check uses the
    // whole local-day window so rows written before timezone-aware bucketing
    // (keyed at server-local midnight) are still matched.
    const today = startOfDayInTz(date, tz);
    const window = dayWindowInTz(date, tz);

    const existing = await prisma.attendance.findFirst({
      where: {
        employeeId,
        date: { gte: window.start, lt: window.end },
      },
    });

    if (existing && existing.clockIn) {
      throw new Error('Already punched in today');
    }

    const clockInTime = new Date();
    const rules = await this.applyAttendanceRules(
      employeeId,
      clockInTime,
      undefined,
      employee.shiftId || undefined
    );

    // Create or update attendance
    const attendance = existing
      ? await prisma.attendance.update({
          where: { id: existing.id },
          data: {
            clockIn: clockInTime,
            shiftId: employee.shiftId,
            status: rules.status,
            isLate: rules.isLate,
            lateMinutes: rules.lateMinutes,
            notes,
          },
        })
      : await prisma.attendance.create({
          data: {
            employeeId,
            date: today,
            clockIn: clockInTime,
            shiftId: employee.shiftId,
            status: rules.status,
            isLate: rules.isLate,
            lateMinutes: rules.lateMinutes,
            notes,
          },
        });

    return attendance;
  }

  /**
   * Punch out
   */
  static async punchOut(
    employeeId: string,
    breakDuration: number = 0,
    date: Date = new Date(),
    notes?: string
  ) {
    const tz = await this.employeeTimezone(employeeId);
    const window = dayWindowInTz(date, tz);

    const attendance = await prisma.attendance.findFirst({
      where: {
        employeeId,
        date: { gte: window.start, lt: window.end },
      },
    });

    if (!attendance || !attendance.clockIn) {
      throw new Error('Please punch in first');
    }

    if (attendance.clockOut) {
      throw new Error('Already punched out today');
    }

    const clockOutTime = new Date();
    const totalHours = this.calculateHours(
      attendance.clockIn,
      clockOutTime,
      breakDuration
    );

    // Re-apply rules with clock out
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { shift: true },
    });

    const rules = await this.applyAttendanceRules(
      employeeId,
      attendance.clockIn,
      clockOutTime,
      employee?.shiftId || undefined
    );

    // Update attendance
    const updated = await prisma.attendance.update({
      where: { id: attendance.id },
      data: {
        clockOut: clockOutTime,
        breakDuration,
        totalHours,
        status: rules.status,
        isEarlyDeparture: rules.isEarlyDeparture,
        earlyMinutes: rules.earlyMinutes,
        notes,
      },
    });

    return updated;
  }

  /**
   * Get monthly attendance summary
   */
  static async getMonthlySummary(
    employeeId: string,
    month: number,
    year: number
  ) {
    const tz = await this.employeeTimezone(employeeId);
    const window = monthWindowInTz(year, month, tz);

    const attendances = await prisma.attendance.findMany({
      where: {
        employeeId,
        date: { gte: window.start, lt: window.end },
      },
    });

    const totalDays = daysInMonth(year, month);
    const presentDays = attendances.filter(
      (a) => a.status === AttendanceStatus.PRESENT
    ).length;
    const leaveDays = attendances.filter(
      (a) => a.status === AttendanceStatus.ON_LEAVE
    ).length;
    const lateCount = attendances.filter((a) => a.isLate).length;
    const earlyCount = attendances.filter((a) => a.isEarlyDeparture).length;
    const totalHours = attendances.reduce(
      (sum, a) => sum + (a.totalHours || 0),
      0
    );

    // Unpaid days (calendar-day payroll basis): only HR-marked ABSENT records
    // and approved Loss-of-Pay leave deduct. Weekends, holidays, approved paid
    // leave and days with no punch record are paid — a missed punch must never
    // silently cut salary.
    const absentDays = attendances.filter(
      (a) => a.status === AttendanceStatus.ABSENT
    ).length;
    const lopDays = await this.approvedLopDaysInMonth(employeeId, month, year);
    const unpaidDays = Math.min(totalDays, absentDays + lopDays);
    const payableDays = Math.max(0, totalDays - unpaidDays);

    // Find or create summary
    const existing = await prisma.attendanceSummary.findFirst({
      where: {
        employeeId,
        month,
        year,
      },
    });

    const data = {
      totalDays,
      presentDays,
      absentDays,
      leaveDays,
      lateCount,
      earlyCount,
      totalHours,
      payableDays,
      unpaidDays,
    };

    const summary = existing
      ? await prisma.attendanceSummary.update({
          where: { id: existing.id },
          data,
        })
      : await prisma.attendanceSummary.create({
          data: { employeeId, month, year, ...data },
        });

    return summary;
  }

  /**
   * Calendar days of APPROVED Loss-of-Pay leave that fall inside the given
   * month. Leave dates are date-only values, so the overlap is counted on
   * UTC calendar days.
   */
  static async approvedLopDaysInMonth(
    employeeId: string,
    month: number,
    year: number
  ): Promise<number> {
    const monthStart = new Date(Date.UTC(year, month - 1, 1));
    const monthEnd = new Date(Date.UTC(year, month - 1, daysInMonth(year, month)));

    const lopLeaves = await prisma.leave.findMany({
      where: {
        employeeId,
        type: 'LOP',
        status: 'APPROVED',
        startDate: { lte: monthEnd },
        endDate: { gte: monthStart },
      },
      select: { startDate: true, endDate: true },
    });

    let days = 0;
    for (const leave of lopLeaves) {
      const from = Math.max(leave.startDate.getTime(), monthStart.getTime());
      const to = Math.min(leave.endDate.getTime(), monthEnd.getTime());
      if (to >= from) days += Math.floor((to - from) / DAY_MS) + 1;
    }
    return Math.min(days, daysInMonth(year, month));
  }

  /**
   * Create regularization request
   */
  static async createRegularizationRequest(data: {
    employeeId: string;
    date: Date;
    clockIn?: Date;
    clockOut?: Date;
    reason: string;
  }) {
    // Check if attendance exists
    const attendance = await prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: data.employeeId,
          date: data.date,
        },
      },
    });

    const regularization = await prisma.attendanceRegularization.create({
      data: {
        employeeId: data.employeeId,
        date: data.date,
        clockIn: data.clockIn,
        clockOut: data.clockOut,
        reason: data.reason,
      },
    });

    // The FK lives on Attendance (Attendance.regularizationId).
    // Link the freshly-created regularization back to the attendance row, if any.
    if (attendance) {
      await prisma.attendance.update({
        where: { id: attendance.id },
        data: { regularizationId: regularization.id },
      });
    }

    return regularization;
  }

  /**
   * Approve/reject regularization
   */
  static async processRegularization(
    regularizationId: string,
    status: 'APPROVED' | 'REJECTED',
    approvedBy: string,
    rejectedReason?: string
  ) {
    const regularization = await prisma.attendanceRegularization.findUnique({
      where: { id: regularizationId },
    });

    if (!regularization) {
      throw new Error('Regularization request not found');
    }

    const updated = await prisma.attendanceRegularization.update({
      where: { id: regularizationId },
      data: {
        status,
        approvedBy,
        approvedAt: status === 'APPROVED' ? new Date() : undefined,
        rejectedReason: status === 'REJECTED' ? rejectedReason : undefined,
      },
    });

    // If approved, find the linked attendance (via the FK on Attendance) and apply the regularization values.
    if (status === 'APPROVED') {
      const linkedAttendance = await prisma.attendance.findUnique({
        where: { regularizationId: regularizationId },
      });

      if (linkedAttendance) {
        const updateData: any = {};
        if (regularization.clockIn) {
          updateData.clockIn = regularization.clockIn;
        }
        if (regularization.clockOut) {
          updateData.clockOut = regularization.clockOut;
        }
        if (updateData.clockIn && updateData.clockOut) {
          updateData.totalHours = this.calculateHours(
            updateData.clockIn,
            updateData.clockOut
          );
        }
        updateData.status = AttendanceStatus.REGULARIZED;

        await prisma.attendance.update({
          where: { id: linkedAttendance.id },
          data: updateData,
        });
      }
    }

    return updated;
  }
}

