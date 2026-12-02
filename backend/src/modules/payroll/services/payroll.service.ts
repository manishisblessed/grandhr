import prisma, { toNumber } from '../../../lib/prisma';
import { AttendanceService } from '../../attendance/services/attendance.service';
import {
  DEFAULT_STATUTORY_CONFIG,
  computeStatutory,
  getStatutoryConfig,
} from '../../../services/statutory.service';

export interface PayrollComponent {
  name: string;
  amount: number;
  type: 'EARNING' | 'DEDUCTION';
}

/** Round money to 2dp — Float columns drift without it (Decimal lands in P3). */
const round2 = (n: number): number => Math.round(n * 100) / 100;

export class PayrollService {
  /**
   * Calculate payroll for employee
   */
  static async calculatePayroll(
    employeeId: string,
    month: number,
    year: number
  ) {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        salaryStructures: {
          where: {
            isActive: true,
            effectiveFrom: { lte: new Date(year, month - 1, 1) },
            OR: [
              { effectiveTo: null },
              { effectiveTo: { gte: new Date(year, month - 1, 1) } },
            ],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    });

    if (!employee) {
      throw new Error('Employee not found');
    }

    // Prefer a formal salary structure; otherwise synthesize one from the
    // employee's flat salary so payroll still works before structures are set up.
    const salaryStructure = employee.salaryStructures[0];
    const components = (salaryStructure?.components as any) || {};
    const earnings = components.earnings || [];
    const deductions = components.deductions || [];

    // Calculate base salary. Money columns are Prisma Decimals — convert to a
    // plain number BEFORE any arithmetic (`decimal + number` concatenates via
    // string coercion and silently corrupts the salary).
    const baseSalary = toNumber(employee.salary ?? salaryStructure?.baseSalary);
    if (!baseSalary) {
      throw new Error('No salary configured for employee (set employee.salary or a salary structure)');
    }

    // Calculate total earnings
    const totalEarnings = earnings.reduce(
      (sum: number, e: any) => sum + (e.amount || 0),
      baseSalary
    );

    // Refresh and read the month's attendance summary so pro-rating always
    // reflects the latest punches, HR marks and approved LOP leave.
    const attendanceSummary = await AttendanceService.getMonthlySummary(
      employeeId,
      month,
      year
    );

    const totalDays = attendanceSummary?.totalDays || 0;

    // Calendar-day basis: payableDays = days in month − unpaid absence
    // (HR-marked ABSENT + approved LOP). Weekends, holidays, paid leave and
    // missing-punch days are paid. A summary written before payableDays
    // existed has payableDays=0 AND unpaidDays=0 — treat it as "not computed"
    // and pay the full month instead of zeroing the salary.
    const payableDays = attendanceSummary
      ? attendanceSummary.payableDays > 0 || attendanceSummary.unpaidDays > 0
        ? attendanceSummary.payableDays
        : totalDays
      : 0;

    // Calculate pro-rated salary if needed
    const actualEarnings = round2(this.proRate(totalEarnings, payableDays, totalDays));

    // Statutory deductions (India): per-company configurable PF/ESI/PT/TDS.
    const statutoryConfig = await getStatutoryConfig(employee.companyId);
    const { pf, esi, pt, tds } = computeStatutory(actualEarnings, statutoryConfig);

    // Calculate other deductions
    const totalDeductions = round2(
      deductions.reduce((sum: number, d: any) => sum + (d.amount || 0), 0) +
        pf +
        esi +
        pt +
        tds
    );

    // Calculate net salary
    const netSalary = round2(actualEarnings - totalDeductions);

    // Check if payroll already exists
    const existing = await prisma.payroll.findUnique({
      where: {
        employeeId_month_year: {
          employeeId,
          month,
          year,
        },
      },
    });

    if (existing && existing.isLocked) {
      throw new Error('Payroll is locked and cannot be modified');
    }

    // Create or update payroll
    const payroll = existing
      ? await prisma.payroll.update({
          where: { id: existing.id },
          data: {
            baseSalary: actualEarnings,
            allowances: earnings.reduce(
              (sum: number, e: any) => sum + (e.amount || 0),
              0
            ),
            deductions: totalDeductions,
            pf,
            esi,
            pt,
            tds,
            tax: tds,
            netSalary,
            attendanceDays: attendanceSummary?.presentDays || 0,
            leaveDays: attendanceSummary?.leaveDays || 0,
            lopDays: attendanceSummary?.unpaidDays || 0,
          },
        })
      : await prisma.payroll.create({
          data: {
            employeeId,
            month,
            year,
            baseSalary: actualEarnings,
            allowances: earnings.reduce(
              (sum: number, e: any) => sum + (e.amount || 0),
              0
            ),
            deductions: totalDeductions,
            pf,
            esi,
            pt,
            tds,
            tax: tds,
            netSalary,
            attendanceDays: attendanceSummary?.presentDays || 0,
            leaveDays: attendanceSummary?.leaveDays || 0,
            lopDays: attendanceSummary?.unpaidDays || 0,
            status: 'PENDING',
          },
        });

    return payroll;
  }

  /**
   * Pro-rate gross earnings by attendance. When totalDays is 0 (no attendance
   * summary yet) the full amount is returned so payroll never silently zeroes.
   * Pure function — unit tested.
   */
  static proRate(totalEarnings: number, presentDays: number, totalDays: number): number {
    if (totalDays <= 0) return totalEarnings;
    const clampedPresent = Math.max(0, Math.min(presentDays, totalDays));
    return (totalEarnings * clampedPresent) / totalDays;
  }

  // Legacy static calculators: thin wrappers over the configurable statutory
  // engine with default settings. Kept because unit tests and older callers
  // use them; new code should go through services/statutory.service.ts.

  /** PF employee share at default settings (12% of basic, ₹15k ceiling). */
  static calculatePF(grossSalary: number): number {
    return computeStatutory(grossSalary, DEFAULT_STATUTORY_CONFIG).pf;
  }

  /** ESI employee share at default settings (0.75% up to ₹21k gross). */
  static calculateESI(grossSalary: number): number {
    return computeStatutory(grossSalary, DEFAULT_STATUTORY_CONFIG).esi;
  }

  /** Professional tax at default slabs. */
  static calculatePT(grossSalary: number): number {
    return computeStatutory(grossSalary, DEFAULT_STATUTORY_CONFIG).pt;
  }

  /** Monthly TDS at default (old-regime) slabs. */
  static calculateTDS(grossSalary: number): number {
    return computeStatutory(grossSalary, DEFAULT_STATUTORY_CONFIG).tds;
  }

  /**
   * Lock payroll (make it immutable)
   */
  static async lockPayroll(
    payrollId: string,
    lockedBy: string
  ) {
    return prisma.payroll.update({
      where: { id: payrollId },
      data: {
        isLocked: true,
        lockedAt: new Date(),
        lockedBy,
        status: 'PROCESSED',
      },
    });
  }

  /**
   * Process payroll for all employees
   */
  static async processPayrollForCompany(
    companyId: string,
    month: number,
    year: number
  ) {
    const employees = await prisma.employee.findMany({
      where: {
        companyId,
        isActive: true,
      },
    });

    const results = [];

    for (const employee of employees) {
      try {
        const payroll = await this.calculatePayroll(
          employee.id,
          month,
          year
        );
        results.push({ employeeId: employee.id, success: true, payroll });
      } catch (error: any) {
        results.push({
          employeeId: employee.id,
          success: false,
          error: error.message,
        });
      }
    }

    return results;
  }
}

