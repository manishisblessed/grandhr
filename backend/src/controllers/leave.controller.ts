import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import { sendRenderedEmail } from '../utils/email.util';
import { renderLeaveDecisionEmail } from '../utils/email-templates';
import { createNotificationHelper } from './notification.controller';
import prisma from '../lib/prisma';
import {
  approvalScope,
  approvalScopeEmployeeWhere,
  canDecideOwnRequest,
  employeeCompanyWhere,
  inApprovalScope,
  ownsCompany,
} from '../utils/scope';
import { clampLimit } from '../utils/pagination';
import { LeaveBalanceService } from '../modules/leave/services/leave-balance.service';
import { LeaveType } from '@prisma/client';

const applyLeaveSchema = z.object({
  type: z.enum(['SICK_LEAVE', 'CASUAL_LEAVE', 'EARNED_LEAVE', 'MATERNITY_LEAVE', 'PATERNITY_LEAVE', 'COMP_OFF', 'LOP']),
  startDate: z.string(),
  endDate: z.string(),
  reason: z.string().optional(),
});

const calculateDays = (startDate: Date, endDate: Date): number => {
  const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  return diffDays;
};

const getLeaveTypeLabel = (type: string): string => {
  const labels: Record<string, string> = {
    CASUAL_LEAVE: 'Casual Leave',
    SICK_LEAVE: 'Sick Leave',
    EARNED_LEAVE: 'Earned Leave',
    MATERNITY_LEAVE: 'Maternity Leave',
    PATERNITY_LEAVE: 'Paternity Leave',
    COMP_OFF: 'Compensatory Off',
    LOP: 'Loss of Pay',
  };
  return labels[type] || type;
};

export const applyLeave = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const data = applyLeaveSchema.parse(req.body);

    // Get employee
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const startDate = new Date(data.startDate);
    const endDate = new Date(data.endDate);

    if (startDate > endDate) {
      return res.status(400).json({ message: 'Start date must be before end date' });
    }

    const days = calculateDays(startDate, endDate);

    // Balance check (skipped for LOP, which is unpaid and has no quota). If no
    // policy exists for the type we allow the request rather than hard-blocking.
    if (data.type !== 'LOP') {
      try {
        const bal = await LeaveBalanceService.getBalance(
          user.employee.id,
          data.type as LeaveType,
          startDate.getFullYear(),
        );
        if (bal && bal.balance < days) {
          return res.status(400).json({
            message: `Insufficient ${getLeaveTypeLabel(data.type)} balance. Available: ${bal.balance} day(s), requested: ${days}.`,
          });
        }
      } catch {
        // No policy configured for this type — allow the request through.
      }
    }

    const leave = await prisma.leave.create({
      data: {
        employeeId: user.employee.id,
        type: data.type,
        startDate,
        endDate,
        days,
        reason: data.reason,
      },
    });

    // Create notification for the employee
    await createNotificationHelper(
      userId,
      'Leave Request Submitted',
      `Your ${getLeaveTypeLabel(data.type)} request for ${days} day(s) has been submitted and is pending approval.`,
      'LEAVE',
      '/employee/leaves'
    );

    // Notify approvers. The employee's assigned manager is the primary approver;
    // HR/Company admins are also notified as a fallback / for oversight.
    const notifyUserIds = new Set<string>();

    if (user.employee.managerId) {
      const manager = await prisma.employee.findUnique({
        where: { id: user.employee.managerId },
        select: { userId: true },
      });
      if (manager?.userId) notifyUserIds.add(manager.userId);
    }

    const hrUsers = await prisma.user.findMany({
      where: {
        role: { in: ['COMPANY_ADMIN', 'HR'] as const },
        isActive: true,
        ...employeeCompanyWhere(req),
      },
      select: { id: true },
    });
    hrUsers.forEach((hr) => notifyUserIds.add(hr.id));

    for (const approverId of notifyUserIds) {
      await createNotificationHelper(
        approverId,
        'New Leave Request',
        `${user.employee.firstName} ${user.employee.lastName} has applied for ${getLeaveTypeLabel(data.type)} (${days} days).`,
        'LEAVE',
        '/hr/leaves'
      );
    }

    res.status(201).json({
      message: 'Leave applied successfully',
      leave,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to apply leave' });
  }
};

export const getLeaves = async (req: AuthRequest, res: Response) => {
  try {
    const { status, type, page = '1', limit = '10' } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = clampLimit(limit);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (status) where.status = status;
    if (type) where.type = type;

    Object.assign(where, employeeCompanyWhere(req));
    // HR and admins see the company; a manager sees their team; anyone else
    // only their own (this route used to list everyone's leave to any user).
    const team = approvalScopeEmployeeWhere(await approvalScope(req));
    if (Object.keys(team).length) where.employee = { ...(where.employee || {}), ...team };

    const [leaves, total] = await Promise.all([
      prisma.leave.findMany({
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
              designation: true,
              department: true,
              companyId: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.leave.count({ where }),
    ]);

    res.json({
      leaves,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch leaves' });
  }
};

export const getEmployeeLeaves = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const leaves = await prisma.leave.findMany({
      where: { employeeId: user.employee.id },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ leaves });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch leaves' });
  }
};

export const getLeaveById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const leave = await prisma.leave.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            designation: true,
            companyId: true,
            managerId: true,
            userId: true,
          },
        },
      },
    });

    if (!leave) {
      return res.status(404).json({ message: 'Leave not found' });
    }

    if (!ownsCompany(req, leave.employee?.companyId)) {
      return res.status(404).json({ message: 'Leave not found' });
    }

    // Same rule as the list: your own, your team's (manager) or anyone's (HR).
    const { managerId, userId, ...employee } = leave.employee;
    if (userId !== req.userId && !inApprovalScope(await approvalScope(req), { id: employee.id, managerId })) {
      return res.status(404).json({ message: 'Leave not found' });
    }

    res.json({ leave: { ...leave, employee } });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch leave' });
  }
};

export const updateLeaveStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, rejectedReason } = req.body;

    if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const updateData: any = {
      status,
      approvedBy: req.userId,
      approvedAt: new Date(),
    };

    if (status === 'REJECTED' && rejectedReason) {
      updateData.rejectedReason = rejectedReason;
    }

    // Verify company ownership before updating
    const existingLeave = await prisma.leave.findUnique({
      where: { id },
      include: { employee: { select: { companyId: true, managerId: true, userId: true } } },
    });
    if (!existingLeave) {
      return res.status(404).json({ message: 'Leave not found' });
    }
    if (!ownsCompany(req, existingLeave.employee?.companyId)) {
      return res.status(404).json({ message: 'Leave not found' });
    }
    // Approving your own leave signs off your own paid time off. Withdrawing it
    // is fine (that's what /cancel does too).
    if (status !== 'CANCELLED' && existingLeave.employee?.userId === req.userId && !canDecideOwnRequest(req)) {
      return res.status(403).json({
        message: "You can't approve or reject your own leave. A company admin will review it.",
      });
    }

    // Manager approval routing: a MANAGER may only act on their own team's
    // requests. HR / company / super admins can act on anyone in the company.
    const scope = await approvalScope(req);
    if (!inApprovalScope(scope, { id: existingLeave.employeeId, managerId: existingLeave.employee?.managerId })) {
      return res.status(403).json({ message: 'You can only approve leaves for your own team.' });
    }

    const oldStatus = existingLeave.status;

    const leave = await prisma.leave.update({
      where: { id },
      data: updateData,
      include: {
        employee: {
          include: {
            user: true,
          },
        },
      },
    });

    // Recompute the leave balance from source of truth (approved leaves) so the
    // employee's remaining quota reflects this decision. Safe for approve,
    // reject and cancel transitions. LOP has no quota.
    if (oldStatus !== status && leave.type !== 'LOP') {
      try {
        await LeaveBalanceService.calculateBalance(
          leave.employeeId,
          leave.type,
          new Date(leave.startDate).getFullYear(),
        );
      } catch {
        // No policy for this type — nothing to recompute.
      }
    }

    // Get approver info
    const approver = await prisma.user.findUnique({
      where: { id: req.userId! },
      include: { employee: true },
    });

    const approverName = approver?.employee 
      ? `${approver.employee.firstName} ${approver.employee.lastName}`
      : approver?.email || 'HR Team';

    // Create in-app notification for the employee
    if (leave.employee.user) {
      const notificationTitle = status === 'APPROVED' 
        ? 'Leave Request Approved! ✅' 
        : 'Leave Request Rejected ❌';
      
      const notificationMessage = status === 'APPROVED'
        ? `Your ${getLeaveTypeLabel(leave.type)} request for ${leave.days} day(s) from ${new Date(leave.startDate).toLocaleDateString()} to ${new Date(leave.endDate).toLocaleDateString()} has been approved by ${approverName}.`
        : `Your ${getLeaveTypeLabel(leave.type)} request has been rejected by ${approverName}. Reason: ${rejectedReason || 'Not specified'}`;

      await createNotificationHelper(
        leave.employee.user.id,
        notificationTitle,
        notificationMessage,
        status === 'APPROVED' ? 'SUCCESS' : 'WARNING',
        '/employee/leaves'
      );

      const rendered = renderLeaveDecisionEmail({
        employeeName: `${leave.employee.firstName} ${leave.employee.lastName}`.trim(),
        approverName,
        status: status as 'APPROVED' | 'REJECTED',
        leaveTypeLabel: getLeaveTypeLabel(leave.type),
        startDate: leave.startDate,
        endDate: leave.endDate,
        days: leave.days,
        reason: rejectedReason,
      });

      // Fire-and-forget — email failure should never block the API response.
      sendRenderedEmail(leave.employee.user.email, rendered).catch((err) => {
        console.error('Failed to send leave status email:', err);
      });
    }

    res.json({
      message: 'Leave status updated successfully',
      leave,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to update leave status' });
  }
};

export const cancelLeave = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.userId!;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });
    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const leave = await prisma.leave.findUnique({
      where: { id },
      include: { employee: { select: { companyId: true } } },
    });
    if (!leave) return res.status(404).json({ message: 'Leave not found' });
    if (!ownsCompany(req, leave.employee?.companyId)) {
      return res.status(404).json({ message: 'Leave not found' });
    }

    // Employees can only cancel their own pending leaves; same-company
    // admins can cancel any.
    const isPrivileged = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'].includes(user.role);
    if (!isPrivileged && leave.employeeId !== user.employee.id) {
      return res.status(403).json({ message: 'You can only cancel your own leaves' });
    }
    if (!isPrivileged && leave.status !== 'PENDING') {
      return res.status(400).json({ message: 'Only pending leaves can be cancelled' });
    }

    const updated = await prisma.leave.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    // An approved leave that gets cancelled must give its days back: recompute
    // the balance from the source of truth (approved leaves).
    if (leave.status === 'APPROVED' && leave.type !== 'LOP') {
      try {
        await LeaveBalanceService.calculateBalance(
          leave.employeeId,
          leave.type,
          new Date(leave.startDate).getFullYear(),
        );
      } catch {
        // No policy for this type — nothing to recompute.
      }
    }

    res.json({ message: 'Leave cancelled', leave: updated });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to cancel leave' });
  }
};

export const getLeaveBalance = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });

    if (!user || !user.employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const currentYear = new Date().getFullYear();

    // Compute real balances from the company's leave policies + approved leaves.
    // getAllBalances lazily creates any missing balance rows from policy.
    try {
      const computed = await LeaveBalanceService.getAllBalances(user.employee.id, currentYear);
      if (computed.length > 0) {
        const result: Record<string, { total: number; used: number; remaining: number }> = {};
        computed.forEach((b) => {
          result[b.leaveType] = {
            total: b.accrued + b.carryForward,
            used: b.used,
            remaining: b.balance,
          };
        });
        return res.json({ year: currentYear, balances: result });
      }
    } catch {
      // Fall through to the legacy computation below.
    }

    // Fallback: calculate from leave records (used only when no policies exist)
    const approvedLeaves = await prisma.leave.findMany({
      where: {
        employeeId: user.employee.id,
        status: 'APPROVED',
        startDate: {
          gte: new Date(`${currentYear}-01-01`),
          lte: new Date(`${currentYear}-12-31`),
        },
      },
    });

    const usedLeaves = approvedLeaves.reduce((sum, leave) => sum + leave.days, 0);

    const leaveBalances = {
      SICK_LEAVE: { total: 12, used: 0, remaining: 12 },
      CASUAL_LEAVE: { total: 12, used: 0, remaining: 12 },
      EARNED_LEAVE: { total: 15, used: 0, remaining: 15 },
      MATERNITY_LEAVE: { total: 26, used: 0, remaining: 26 },
      PATERNITY_LEAVE: { total: 5, used: 0, remaining: 5 },
      COMP_OFF: { total: 0, used: 0, remaining: 0 },
      LOP: { total: 0, used: 0, remaining: 0 },
    };

    approvedLeaves.forEach((leave) => {
      if (leaveBalances[leave.type as keyof typeof leaveBalances]) {
        leaveBalances[leave.type as keyof typeof leaveBalances].used += leave.days;
        leaveBalances[leave.type as keyof typeof leaveBalances].remaining -= leave.days;
      }
    });

    res.json({
      year: currentYear,
      totalUsed: usedLeaves,
      balances: leaveBalances,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch leave balance' });
  }
};
