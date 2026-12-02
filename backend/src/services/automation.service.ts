import prisma from '../lib/prisma';
import { PayrollService } from '../modules/payroll/services/payroll.service';
import {
  DEFAULT_TIMEZONE,
  startOfDayInTz,
  dayWindowInTz,
  weekdayInTz,
  wallClockInTz,
} from '../utils/time';

export interface AutomationConfig {
  type: string;
  schedule: string;
  config: any;
  companyId?: string;
}

/**
 * Automation Service - Handles all automated HR tasks (Autobots)
 */
export class AutomationService {

  /**
   * Auto-process payroll for all active employees of ONE company.
   *
   * Delegates to PayrollService — the single payroll engine (salary structure,
   * payable-days pro-rating, statutory PF/ESI/PT/TDS, lock handling). This
   * service used to carry its own contradictory formula (annual tax slabs
   * applied to monthly income); that math is gone.
   */
  static async autoProcessPayroll(companyId?: string, month?: number, year?: number) {
    if (!companyId) {
      throw new Error('Auto-payroll requires a company: refusing to process all tenants at once.');
    }

    const currentDate = new Date();
    const payrollMonth = month || currentDate.getMonth() + 1;
    const payrollYear = year || currentDate.getFullYear();

    try {
      const runs = await PayrollService.processPayrollForCompany(
        companyId,
        payrollMonth,
        payrollYear
      );

      const results = {
        processed: 0,
        skipped: 0,
        errors: [] as string[],
      };

      const employeeIds = runs.filter((r) => r.success).map((r) => r.employeeId);
      const users = employeeIds.length
        ? await prisma.employee.findMany({
            where: { id: { in: employeeIds } },
            select: { id: true, userId: true },
          })
        : [];
      const userByEmployee = new Map(users.map((u) => [u.id, u.userId]));

      for (const run of runs) {
        if (run.success) {
          results.processed++;
          const userId = userByEmployee.get(run.employeeId);
          if (userId) {
            await this.sendNotification(userId, {
              title: 'Payroll Processed',
              message: `Your payroll for ${this.getMonthName(payrollMonth)} ${payrollYear} has been processed.`,
              type: 'SUCCESS',
              // Sent to the employee: open their own payslips, not HR payroll.
              link: `/employee/salary`,
            });
          }
        } else if (/locked/i.test(run.error || '')) {
          results.skipped++;
        } else {
          results.errors.push(`Employee ${run.employeeId}: ${run.error}`);
        }
      }

      return results;
    } catch (error: any) {
      throw new Error(`Auto-payroll processing failed: ${error.message}`);
    }
  }

  /**
   * Auto-mark attendance for employees
   */
  static async autoMarkAttendance(companyId?: string, date?: Date) {
    const now = date || new Date();

    try {
      // Day bucketing happens in the company's timezone, consistent with
      // punch-in/out, so auto-marked rows share the same day keys.
      const company = companyId
        ? await prisma.company.findUnique({ where: { id: companyId }, select: { timezone: true } })
        : null;
      const tz = company?.timezone || DEFAULT_TIMEZONE;
      const dayKey = startOfDayInTz(now, tz);
      const window = dayWindowInTz(now, tz);

      const employees = await prisma.employee.findMany({
        where: {
          isActive: true,
          ...(companyId && { companyId }),
        },
      });

      const results = {
        marked: 0,
        skipped: 0,
        errors: [] as string[],
      };

      for (const employee of employees) {
        try {
          // Check if attendance already exists anywhere in the local day
          const existing = await prisma.attendance.findFirst({
            where: {
              employeeId: employee.id,
              date: { gte: window.start, lt: window.end },
            },
          });

          if (existing) {
            results.skipped++;
            continue;
          }

          // Check if it's a holiday or weekend (in the company's timezone)
          const isHoliday = await this.isHoliday(dayKey, companyId, tz);
          const isWeekend = [0, 6].includes(weekdayInTz(now, tz));

          let status = 'PRESENT';
          if (isHoliday) status = 'HOLIDAY';
          else if (isWeekend) status = 'WEEKEND';

          // Create attendance record
          await prisma.attendance.create({
            data: {
              employeeId: employee.id,
              date: dayKey,
              status: status as any,
            },
          });

          results.marked++;
        } catch (error: any) {
          results.errors.push(`Employee ${employee.employeeId}: ${error.message}`);
        }
      }

      return results;
    } catch (error: any) {
      throw new Error(`Auto-attendance marking failed: ${error.message}`);
    }
  }

  /**
   * Auto-update leave balances
   */
  static async autoUpdateLeaveBalances(companyId?: string) {
    try {
      const employees = await prisma.employee.findMany({
        where: {
          isActive: true,
          ...(companyId && { companyId }),
        },
        include: {
          leaves: {
            where: {
              status: 'APPROVED',
              startDate: {
                lte: new Date(),
              },
            },
          },
        },
      });

      const results = {
        updated: 0,
        errors: [] as string[],
      };

      for (const employee of employees) {
        try {
          // Get leave config
          const leaveConfig = await this.getLeaveConfig(companyId);

          // Calculate leave balances
          const balances = this.calculateLeaveBalances(employee.leaves, leaveConfig);

          // Update employee custom fields with leave balances
          const customFields = (employee.customFields as any) || {};
          customFields.leaveBalances = balances;

          await prisma.employee.update({
            where: { id: employee.id },
            data: { customFields },
          });

          results.updated++;
        } catch (error: any) {
          results.errors.push(`Employee ${employee.employeeId}: ${error.message}`);
        }
      }

      return results;
    } catch (error: any) {
      throw new Error(`Auto leave balance update failed: ${error.message}`);
    }
  }

  /**
   * Send automated reminders
   */
  static async sendReminders(companyId?: string) {
    try {
      // Pending leave requests reminder
      await this.remindPendingLeaves(companyId);

      // Missing attendance reminder
      await this.remindMissingAttendance(companyId);

      // Upcoming payroll reminder
      await this.remindUpcomingPayroll(companyId);

      return { success: true };
    } catch (error: any) {
      throw new Error(`Reminder sending failed: ${error.message}`);
    }
  }

  // Helper methods
  private static async sendNotification(userId: string, notification: any) {
    await prisma.notification.create({
      data: {
        userId,
        ...notification,
      },
    });
  }

  private static getMonthName(month: number): string {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return months[month - 1];
  }

  private static async isHoliday(
    date: Date,
    companyId?: string,
    tz: string = DEFAULT_TIMEZONE
  ): Promise<boolean> {
    // Check company-specific holidays from configuration
    if (companyId) {
      const holidayConfig = await prisma.configuration.findUnique({
        where: {
          companyId_key: {
            companyId,
            key: 'HOLIDAYS',
          },
        },
      });

      if (holidayConfig) {
        const holidays = holidayConfig.value as any[];
        // Compare the company-local date, not the UTC date: local midnight in
        // IST is still the previous day in UTC.
        const wall = wallClockInTz(date, tz);
        const dateStr = `${wall.year}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
        return holidays.some(h => h.date === dateStr);
      }
    }

    return false;
  }

  private static async getLeaveConfig(companyId?: string): Promise<any> {
    if (companyId) {
      const config = await prisma.configuration.findUnique({
        where: {
          companyId_key: {
            companyId,
            key: 'LEAVE_CONFIG',
          },
        },
      });
      if (config) return config.value;
    }

    return {
      sickLeave: 12,
      casualLeave: 12,
      earnedLeave: 15,
      maternityLeave: 26,
      paternityLeave: 7,
    };
  }

  private static calculateLeaveBalances(leaves: any[], config: any): any {
    const balances: any = {
      sickLeave: config.sickLeave || 12,
      casualLeave: config.casualLeave || 12,
      earnedLeave: config.earnedLeave || 15,
      maternityLeave: config.maternityLeave || 26,
      paternityLeave: config.paternityLeave || 7,
    };

    for (const leave of leaves) {
      if (balances[leave.type.toLowerCase()] !== undefined) {
        balances[leave.type.toLowerCase()] -= leave.days;
      }
    }

    return balances;
  }

  private static async remindPendingLeaves(companyId?: string) {
    const pendingLeaves = await prisma.leave.findMany({
      where: {
        status: 'PENDING',
        ...(companyId && {
          employee: { companyId },
        }),
      },
      include: {
        employee: {
          include: {
            user: true,
            manager: {
              include: {
                user: true,
              },
            },
          },
        },
      },
    });

    for (const leave of pendingLeaves) {
      if (leave.employee.manager) {
        await this.sendNotification(leave.employee.manager.userId, {
          title: 'Pending Leave Request',
          message: `${leave.employee.firstName} ${leave.employee.lastName} has a pending leave request.`,
          type: 'WARNING',
          link: `/hr/leaves`,
        });
      }
    }
  }

  private static async remindMissingAttendance(companyId?: string) {
    const company = companyId
      ? await prisma.company.findUnique({ where: { id: companyId }, select: { timezone: true } })
      : null;
    const tz = company?.timezone || DEFAULT_TIMEZONE;
    const window = dayWindowInTz(new Date(Date.now() - 24 * 60 * 60 * 1000), tz);

    const employees = await prisma.employee.findMany({
      where: {
        isActive: true,
        ...(companyId && { companyId }),
      },
      include: {
        user: true,
        attendances: {
          where: {
            date: { gte: window.start, lt: window.end },
          },
        },
      },
    });

    for (const employee of employees) {
      if (employee.attendances.length === 0) {
        await this.sendNotification(employee.userId, {
          title: 'Missing Attendance',
          message: 'Please mark your attendance for yesterday.',
          type: 'WARNING',
          // Sent to the employee: their own attendance (where they can request a fix).
          link: `/employee/attendance`,
        });
      }
    }
  }

  private static async remindUpcomingPayroll(companyId?: string) {
    const currentDate = new Date();
    const payrollDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), 25); // 25th of month

    if (currentDate.getDate() === payrollDate.getDate() - 1) {
      const hrUsers = await prisma.user.findMany({
        where: {
          role: { in: ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'] },
          ...(companyId && { companyId }),
        },
      });

      for (const user of hrUsers) {
        await this.sendNotification(user.id, {
          title: 'Payroll Processing Reminder',
          message: 'Payroll processing is due tomorrow. Please review and process.',
          type: 'INFO',
          link: `/hr/payroll`,
        });
      }
    }
  }
}

