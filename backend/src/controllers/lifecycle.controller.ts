import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { findEmployeeInScope } from '../utils/scope';
import { toNumber } from '../lib/prisma';

/**
 * Employee lifecycle (P4): confirmation, transfer, promotion, resignation and
 * termination — the "firing" end of hiring-to-firing. Every action records an
 * EmployeeLifecycleEvent so the employee has an auditable history. Exits also
 * deactivate the login and revoke tokens, so a departed employee cannot keep
 * using the app.
 */

const dateString = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');

export const getLifecycleHistory = async (req: AuthRequest, res: Response) => {
  try {
    const employee = await findEmployeeInScope(req, req.params.id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    const events = await prisma.employeeLifecycleEvent.findMany({
      where: { employeeId: employee.id },
      orderBy: { eventDate: 'desc' },
    });
    res.json({ events });
  } catch {
    res.status(500).json({ message: 'Failed to load lifecycle history' });
  }
};

export const confirmEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const { confirmationDate } = z.object({ confirmationDate: dateString.optional() }).parse(req.body);
    const employee = await findEmployeeInScope(req, req.params.id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (employee.employmentStatus === 'CONFIRMED') {
      return res.status(400).json({ message: 'Employee is already confirmed' });
    }
    const date = confirmationDate ? new Date(confirmationDate) : new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employee.id },
        data: { employmentStatus: 'CONFIRMED', confirmationDate: date },
      });
      await tx.employeeLifecycleEvent.create({
        data: {
          employeeId: employee.id,
          eventType: 'CONFIRMATION',
          eventDate: date,
          previousValue: { status: employee.employmentStatus },
          newValue: { status: 'CONFIRMED' },
          initiatedBy: req.userId || null,
          approvedBy: req.userId || null,
          approvedAt: new Date(),
          status: 'APPROVED',
        },
      });
      return emp;
    });
    res.json({ message: 'Employee confirmed', employee: updated });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to confirm employee' });
  }
};

export const transferEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const data = z.object({
      departmentId: z.string().optional().nullable(),
      locationId: z.string().optional().nullable(),
      managerId: z.string().optional().nullable(),
      transferDate: dateString.optional(),
      reason: z.string().trim().max(500).optional(),
    }).parse(req.body);
    const employee = await findEmployeeInScope(req, req.params.id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (data.managerId) {
      if (data.managerId === employee.id) return res.status(400).json({ message: 'An employee cannot report to themselves' });
      const manager = await findEmployeeInScope(req, data.managerId);
      if (!manager) return res.status(400).json({ message: 'Manager not found' });
    }
    const previousValue = {
      departmentId: employee.departmentId,
      locationId: employee.locationId,
      managerId: employee.managerId,
    };
    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employee.id },
        data: {
          ...(data.departmentId !== undefined ? { departmentId: data.departmentId || null } : {}),
          ...(data.locationId !== undefined ? { locationId: data.locationId || null } : {}),
          ...(data.managerId !== undefined ? { managerId: data.managerId || null } : {}),
        },
      });
      await tx.employeeLifecycleEvent.create({
        data: {
          employeeId: employee.id,
          eventType: 'TRANSFER',
          eventDate: data.transferDate ? new Date(data.transferDate) : new Date(),
          previousValue,
          newValue: { departmentId: emp.departmentId, locationId: emp.locationId, managerId: emp.managerId },
          reason: data.reason || null,
          initiatedBy: req.userId || null,
          status: 'APPROVED',
        },
      });
      return emp;
    });
    res.json({ message: 'Employee transferred', employee: updated });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to transfer employee' });
  }
};

export const promoteEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const data = z.object({
      designationId: z.string().min(1),
      salary: z.number().min(0).optional(),
      promotionDate: dateString.optional(),
      reason: z.string().trim().max(500).optional(),
    }).parse(req.body);
    const employee = await findEmployeeInScope(req, req.params.id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    const designation = await prisma.designation.findFirst({
      where: { id: data.designationId, companyId: employee.companyId || undefined },
    });
    if (!designation) return res.status(400).json({ message: 'Designation not found' });
    const previousValue = { designationId: employee.designationId, salary: toNumber(employee.salary) };
    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employee.id },
        data: {
          designationId: data.designationId,
          ...(data.salary !== undefined ? { salary: data.salary } : {}),
        },
      });
      await tx.employeeLifecycleEvent.create({
        data: {
          employeeId: employee.id,
          eventType: 'PROMOTION',
          eventDate: data.promotionDate ? new Date(data.promotionDate) : new Date(),
          previousValue,
          newValue: { designationId: emp.designationId, salary: toNumber(emp.salary) },
          reason: data.reason || null,
          initiatedBy: req.userId || null,
          status: 'APPROVED',
        },
      });
      return emp;
    });
    res.json({ message: 'Employee promoted', employee: updated });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to promote employee' });
  }
};

/** Shared exit path for resignation + termination. */
const processExit = async (
  req: AuthRequest,
  res: Response,
  eventType: 'RESIGNATION' | 'TERMINATION',
) => {
  try {
    const data = z.object({
      lastWorkingDate: dateString,
      reason: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    const employee = await findEmployeeInScope(req, req.params.id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (!employee.isActive) return res.status(400).json({ message: 'Employee has already exited' });

    // The last company admin must not be able to exit themselves into a
    // locked-out tenant.
    const user = await prisma.user.findUnique({ where: { id: employee.userId } });
    if (user && user.role === 'COMPANY_ADMIN') {
      const otherAdmins = await prisma.user.count({
        where: { companyId: employee.companyId, role: 'COMPANY_ADMIN', isActive: true, id: { not: user.id } },
      });
      if (otherAdmins === 0) {
        return res.status(400).json({ message: 'Cannot offboard the only company admin. Assign another admin first.' });
      }
    }

    const lastWorkingDate = new Date(data.lastWorkingDate);
    const status = eventType === 'RESIGNATION' ? 'RESIGNED' : 'TERMINATED';

    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employee.id },
        data: {
          employmentStatus: status,
          exitDate: lastWorkingDate,
          exitReason: data.reason || null,
          isActive: false,
        },
      });
      // Kill the login: deactivate + bump tokenVersion so existing access and
      // refresh tokens die immediately.
      await tx.user.update({
        where: { id: employee.userId },
        data: { isActive: false, tokenVersion: { increment: 1 }, refreshToken: null },
      });
      await tx.employeeLifecycleEvent.create({
        data: {
          employeeId: employee.id,
          eventType,
          eventDate: lastWorkingDate,
          previousValue: { status: employee.employmentStatus },
          newValue: { status, lastWorkingDate: lastWorkingDate.toISOString() },
          reason: data.reason || null,
          initiatedBy: req.userId || null,
          status: 'APPROVED',
        },
      });
      return emp;
    });

    res.json({
      message: eventType === 'RESIGNATION' ? 'Resignation processed — account deactivated' : 'Employee terminated — account deactivated',
      employee: updated,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to process exit' });
  }
};

export const resignEmployee = (req: AuthRequest, res: Response) => processExit(req, res, 'RESIGNATION');
export const terminateEmployee = (req: AuthRequest, res: Response) => processExit(req, res, 'TERMINATION');
