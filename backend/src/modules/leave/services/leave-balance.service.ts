import { LeaveType } from '@prisma/client';
import prisma from '../../../lib/prisma';
import { LeavePolicyService } from './leave-policy.service';


export interface LeaveBalanceInputs {
  accrualRate?: number | null;
  monthsElapsed: number;
  used: number;
  carryForwardEnabled?: boolean | null;
  maxCarryForward?: number | null;
  previousBalance?: number;
}

export interface LeaveBalanceResult {
  accrued: number;
  used: number;
  carryForward: number;
  balance: number;
}

/**
 * Pure leave-balance math, extracted so it can be unit tested without a DB.
 * balance = accrued + carryForward - used, where accrued is prorated by months
 * elapsed and carryForward is capped by policy.maxCarryForward.
 */
export function computeLeaveBalance(inputs: LeaveBalanceInputs): LeaveBalanceResult {
  const accrued = inputs.accrualRate ? inputs.monthsElapsed * inputs.accrualRate : 0;

  let carryForward = 0;
  if (inputs.carryForwardEnabled && typeof inputs.previousBalance === 'number') {
    carryForward =
      typeof inputs.maxCarryForward === 'number' && inputs.maxCarryForward !== null
        ? Math.min(inputs.previousBalance, inputs.maxCarryForward)
        : inputs.previousBalance;
    // A negative prior-year balance (overdrawn leave) never carries forward
    // as a debt — it was already unpaid in its own year.
    carryForward = Math.max(0, carryForward);
  }

  const balance = accrued + carryForward - inputs.used;
  return { accrued, used: inputs.used, carryForward, balance };
}

export class LeaveBalanceService {
  /**
   * Calculate and update leave balance
   */
  static async calculateBalance(
    employeeId: string,
    leaveType: LeaveType,
    year: number
  ) {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee || !employee.companyId) {
      throw new Error('Employee not found or company not assigned');
    }

    // Get active policy
    const policy = await LeavePolicyService.getPolicyByType(
      employee.companyId,
      leaveType
    );

    if (!policy) {
      throw new Error(`No active policy found for ${leaveType}`);
    }

    // Get existing balance
    let balance = await prisma.leaveBalance.findFirst({
      where: {
        employeeId,
        leaveType,
        year,
      },
    });

    // Months of accrual earned so far: includes the current month, capped at
    // a full year. (January = 1 month accrued, December = 12.)
    const currentDate = new Date();
    const monthsElapsed = Math.min(
      12,
      Math.max(
        0,
        (currentDate.getFullYear() - year) * 12 + currentDate.getMonth() + 1
      )
    );

    // Carry-forward comes from the PRIOR year's closing balance. Reading the
    // same year's row here would re-add the current balance on every
    // recomputation and inflate it without bound.
    const previousYearRow = await prisma.leaveBalance.findFirst({
      where: {
        employeeId,
        leaveType,
        year: year - 1,
      },
    });

    // Get used leaves
    const leaves = await prisma.leave.findMany({
      where: {
        employeeId,
        type: leaveType,
        startDate: {
          gte: new Date(year, 0, 1),
          lt: new Date(year + 1, 0, 1),
        },
        status: 'APPROVED',
      },
    });

    const used = leaves.reduce((sum, leave) => sum + leave.days, 0);

    // Delegate the arithmetic to the pure helper (unit tested).
    const {
      accrued,
      carryForward,
      balance: currentBalance,
    } = computeLeaveBalance({
      accrualRate: policy.accrualRate,
      monthsElapsed,
      used,
      carryForwardEnabled: policy.carryForward,
      maxCarryForward: policy.maxCarryForward,
      previousBalance: previousYearRow?.balance,
    });

    // Update or create balance
    if (balance) {
      balance = await prisma.leaveBalance.update({
        where: { id: balance.id },
        data: {
          accrued,
          used,
          balance: currentBalance,
          carryForward,
        },
      });
    } else {
      balance = await prisma.leaveBalance.create({
        data: {
          employeeId,
          leaveType,
          accrued,
          used,
          balance: currentBalance,
          carryForward,
          year,
        },
      });
    }

    return balance;
  }

  /**
   * Get leave balance
   */
  static async getBalance(
    employeeId: string,
    leaveType: LeaveType,
    year: number
  ) {
    let balance = await prisma.leaveBalance.findFirst({
      where: {
        employeeId,
        leaveType,
        year,
      },
    });

    // If balance doesn't exist, calculate it
    if (!balance) {
      balance = await this.calculateBalance(employeeId, leaveType, year);
    }

    return balance;
  }

  /**
   * Get all balances for employee
   */
  static async getAllBalances(employeeId: string, year: number) {
    const balances = await prisma.leaveBalance.findMany({
      where: {
        employeeId,
        year,
      },
    });

    // Get all leave types and ensure balance exists for each
    const leaveTypes = Object.values(LeaveType);
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee || !employee.companyId) {
      return balances;
    }

    for (const leaveType of leaveTypes) {
      const exists = balances.find((b) => b.leaveType === leaveType);
      if (!exists) {
        try {
          const newBalance = await this.calculateBalance(
            employeeId,
            leaveType,
            year
          );
          balances.push(newBalance);
        } catch (error) {
          // Policy might not exist for this leave type
        }
      }
    }

    return balances;
  }

  /**
   * Update balance when leave is approved/rejected
   */
  static async updateBalanceOnLeaveStatusChange(
    leaveId: string,
    oldStatus: string,
    newStatus: string
  ) {
    const leave = await prisma.leave.findUnique({
      where: { id: leaveId },
    });

    if (!leave) {
      return;
    }

    const year = leave.startDate.getFullYear();

    if (oldStatus === 'APPROVED' && newStatus !== 'APPROVED') {
      // Revert the deduction
      const balance = await this.getBalance(leave.employeeId, leave.type, year);
      await prisma.leaveBalance.update({
        where: { id: balance.id },
        data: {
          used: Math.max(0, balance.used - leave.days),
          balance: balance.balance + leave.days,
        },
      });
    } else if (oldStatus !== 'APPROVED' && newStatus === 'APPROVED') {
      // Deduct from balance
      const balance = await this.getBalance(leave.employeeId, leave.type, year);
      await prisma.leaveBalance.update({
        where: { id: balance.id },
        data: {
          used: balance.used + leave.days,
          balance: Math.max(0, balance.balance - leave.days),
        },
      });
    }
  }
}

