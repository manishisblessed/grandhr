import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { companyWhere } from '../utils/scope';

/**
 * Organization structure CRUD (P4): departments, designations, locations,
 * shifts, holidays, leave policies — plus the server-backed org chart.
 * Reads are open to any authenticated member of the company; writes are
 * restricted at the route level to SUPER_ADMIN / COMPANY_ADMIN / HR.
 */

/** Writes need a concrete tenant. (A floating SUPER_ADMIN has none.) */
const requireCompany = (req: AuthRequest, res: Response): string | null => {
  if (!req.companyId) {
    res.status(400).json({ message: 'No company context for this account' });
    return null;
  }
  return req.companyId;
};

const handleUniqueCode = (res: Response, error: any, entity: string): boolean => {
  if (error?.code === 'P2002') {
    res.status(400).json({ message: `A ${entity} with this code already exists` });
    return true;
  }
  return false;
};

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

const departmentSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  parentId: z.string().optional().nullable(),
  headId: z.string().optional().nullable(),
});

export const listDepartments = async (req: AuthRequest, res: Response) => {
  try {
    const departments = await prisma.department.findMany({
      where: { ...companyWhere(req), isActive: true },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { employees: { where: { isActive: true } } } },
      },
      orderBy: { name: 'asc' },
    });
    res.json({ departments });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to load departments' });
  }
};

export const createDepartment = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = departmentSchema.parse(req.body);
    if (data.parentId) {
      const parent = await prisma.department.findFirst({ where: { id: data.parentId, companyId } });
      if (!parent) return res.status(400).json({ message: 'Parent department not found' });
    }
    const department = await prisma.department.create({
      data: { ...data, code: data.code || null, companyId },
    });
    res.status(201).json({ message: 'Department created', department });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'department')) return;
    res.status(500).json({ message: 'Failed to create department' });
  }
};

export const updateDepartment = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = departmentSchema.partial().parse(req.body);
    const existing = await prisma.department.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Department not found' });
    if (data.parentId) {
      if (data.parentId === existing.id) return res.status(400).json({ message: 'A department cannot be its own parent' });
      const parent = await prisma.department.findFirst({ where: { id: data.parentId, companyId } });
      if (!parent) return res.status(400).json({ message: 'Parent department not found' });
    }
    const department = await prisma.department.update({ where: { id: existing.id }, data });
    res.json({ message: 'Department updated', department });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'department')) return;
    res.status(500).json({ message: 'Failed to update department' });
  }
};

export const deleteDepartment = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.department.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Department not found' });
    await prisma.department.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Department deleted' });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to delete department' });
  }
};

// ---------------------------------------------------------------------------
// Designations
// ---------------------------------------------------------------------------

const designationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  level: z.number().int().min(0).max(100).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
});

export const listDesignations = async (req: AuthRequest, res: Response) => {
  try {
    const designations = await prisma.designation.findMany({
      where: { ...companyWhere(req), isActive: true },
      include: { _count: { select: { employees: { where: { isActive: true } } } } },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
    });
    res.json({ designations });
  } catch {
    res.status(500).json({ message: 'Failed to load designations' });
  }
};

export const createDesignation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = designationSchema.parse(req.body);
    const designation = await prisma.designation.create({
      data: { ...data, code: data.code || null, companyId },
    });
    res.status(201).json({ message: 'Designation created', designation });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'designation')) return;
    res.status(500).json({ message: 'Failed to create designation' });
  }
};

export const updateDesignation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = designationSchema.partial().parse(req.body);
    const existing = await prisma.designation.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Designation not found' });
    const designation = await prisma.designation.update({ where: { id: existing.id }, data });
    res.json({ message: 'Designation updated', designation });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'designation')) return;
    res.status(500).json({ message: 'Failed to update designation' });
  }
};

export const deleteDesignation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.designation.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Designation not found' });
    await prisma.designation.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Designation deleted' });
  } catch {
    res.status(500).json({ message: 'Failed to delete designation' });
  }
};

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

const locationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  zipCode: z.string().trim().max(20).optional().nullable(),
  country: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal('')),
  isHeadOffice: z.boolean().optional(),
});

export const listLocations = async (req: AuthRequest, res: Response) => {
  try {
    const locations = await prisma.location.findMany({
      where: { ...companyWhere(req), isActive: true },
      include: { _count: { select: { employees: { where: { isActive: true } } } } },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
    res.json({ locations });
  } catch {
    res.status(500).json({ message: 'Failed to load locations' });
  }
};

export const createLocation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = locationSchema.parse(req.body);
    const location = await prisma.location.create({
      data: { ...data, code: data.code || null, email: data.email || null, companyId },
    });
    res.status(201).json({ message: 'Location created', location });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'location')) return;
    res.status(500).json({ message: 'Failed to create location' });
  }
};

export const updateLocation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = locationSchema.partial().parse(req.body);
    const existing = await prisma.location.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Location not found' });
    const location = await prisma.location.update({
      where: { id: existing.id },
      data: { ...data, email: data.email === '' ? null : data.email },
    });
    res.json({ message: 'Location updated', location });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'location')) return;
    res.status(500).json({ message: 'Failed to update location' });
  }
};

export const deleteLocation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.location.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Location not found' });
    await prisma.location.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Location deleted' });
  } catch {
    res.status(500).json({ message: 'Failed to delete location' });
  }
};

// ---------------------------------------------------------------------------
// Shifts
// ---------------------------------------------------------------------------

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const shiftSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  startTime: z.string().regex(TIME_RE, 'startTime must be HH:MM (24h)'),
  endTime: z.string().regex(TIME_RE, 'endTime must be HH:MM (24h)'),
  breakDuration: z.number().int().min(0).max(480).optional(),
  gracePeriod: z.number().int().min(0).max(240).optional(),
  lateThreshold: z.number().int().min(0).max(480).optional(),
  earlyThreshold: z.number().int().min(0).max(480).optional(),
  isFlexible: z.boolean().optional(),
});

/** Working hours from HH:MM strings; overnight shifts wrap past midnight. */
const shiftWorkingHours = (startTime: string, endTime: string, breakMinutes = 0): number => {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let minutes = eh * 60 + em - (sh * 60 + sm);
  if (minutes <= 0) minutes += 24 * 60;
  return Math.max(0, Math.round(((minutes - breakMinutes) / 60) * 100) / 100);
};

export const listShifts = async (req: AuthRequest, res: Response) => {
  try {
    const shifts = await prisma.shift.findMany({
      where: { ...companyWhere(req), isActive: true },
      include: { _count: { select: { employees: { where: { isActive: true } } } } },
      orderBy: { name: 'asc' },
    });
    res.json({ shifts });
  } catch {
    res.status(500).json({ message: 'Failed to load shifts' });
  }
};

export const createShift = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = shiftSchema.parse(req.body);
    const shift = await prisma.shift.create({
      data: {
        ...data,
        code: data.code || null,
        companyId,
        workingHours: shiftWorkingHours(data.startTime, data.endTime, data.breakDuration ?? 0),
      },
    });
    res.status(201).json({ message: 'Shift created', shift });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'shift')) return;
    res.status(500).json({ message: 'Failed to create shift' });
  }
};

export const updateShift = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = shiftSchema.partial().parse(req.body);
    const existing = await prisma.shift.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Shift not found' });
    const startTime = data.startTime ?? existing.startTime;
    const endTime = data.endTime ?? existing.endTime;
    const breakDuration = data.breakDuration ?? existing.breakDuration;
    const shift = await prisma.shift.update({
      where: { id: existing.id },
      data: { ...data, workingHours: shiftWorkingHours(startTime, endTime, breakDuration) },
    });
    res.json({ message: 'Shift updated', shift });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (handleUniqueCode(res, error, 'shift')) return;
    res.status(500).json({ message: 'Failed to update shift' });
  }
};

export const deleteShift = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.shift.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Shift not found' });
    await prisma.shift.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Shift deleted' });
  } catch {
    res.status(500).json({ message: 'Failed to delete shift' });
  }
};

// ---------------------------------------------------------------------------
// Holidays
// ---------------------------------------------------------------------------

const holidaySchema = z.object({
  name: z.string().trim().min(1).max(120),
  date: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'),
  isRecurring: z.boolean().optional(),
  locationId: z.string().optional().nullable(),
});

export const listHolidays = async (req: AuthRequest, res: Response) => {
  try {
    const year = parseInt(String(req.query.year || ''), 10) || new Date().getFullYear();
    const holidays = await prisma.holiday.findMany({
      where: {
        ...companyWhere(req),
        isActive: true,
        OR: [
          { date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
          { isRecurring: true },
        ],
      },
      orderBy: { date: 'asc' },
    });
    res.json({ holidays, year });
  } catch {
    res.status(500).json({ message: 'Failed to load holidays' });
  }
};

export const createHoliday = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = holidaySchema.parse(req.body);
    const holiday = await prisma.holiday.create({
      data: {
        name: data.name,
        date: new Date(data.date),
        isRecurring: data.isRecurring ?? false,
        locationId: data.locationId || null,
        companyId,
      },
    });
    res.status(201).json({ message: 'Holiday created', holiday });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to create holiday' });
  }
};

export const updateHoliday = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = holidaySchema.partial().parse(req.body);
    const existing = await prisma.holiday.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Holiday not found' });
    const holiday = await prisma.holiday.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.date !== undefined ? { date: new Date(data.date) } : {}),
        ...(data.isRecurring !== undefined ? { isRecurring: data.isRecurring } : {}),
        ...(data.locationId !== undefined ? { locationId: data.locationId || null } : {}),
      },
    });
    res.json({ message: 'Holiday updated', holiday });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to update holiday' });
  }
};

export const deleteHoliday = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.holiday.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Holiday not found' });
    await prisma.holiday.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Holiday deleted' });
  } catch {
    res.status(500).json({ message: 'Failed to delete holiday' });
  }
};

// ---------------------------------------------------------------------------
// Leave policies
// ---------------------------------------------------------------------------

// Must match the Prisma LeaveType enum.
const LEAVE_TYPES = ['SICK_LEAVE', 'CASUAL_LEAVE', 'EARNED_LEAVE', 'MATERNITY_LEAVE', 'PATERNITY_LEAVE', 'COMP_OFF', 'LOP', 'HALF_DAY', 'HOURLY'] as const;

const leavePolicySchema = z.object({
  name: z.string().trim().min(1).max(120),
  leaveType: z.enum(LEAVE_TYPES),
  maxDays: z.number().int().min(0).max(366).optional().nullable(),
  accrualRate: z.number().min(0).max(31).optional().nullable(),
  carryForward: z.boolean().optional(),
  maxCarryForward: z.number().int().min(0).max(366).optional().nullable(),
  requiresApproval: z.boolean().optional(),
  halfDayAllowed: z.boolean().optional(),
  effectiveFrom: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date').optional(),
});

export const listLeavePolicies = async (req: AuthRequest, res: Response) => {
  try {
    const policies = await prisma.leavePolicy.findMany({
      where: { ...companyWhere(req), isActive: true },
      orderBy: [{ leaveType: 'asc' }, { name: 'asc' }],
    });
    res.json({ policies });
  } catch {
    res.status(500).json({ message: 'Failed to load leave policies' });
  }
};

export const createLeavePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = leavePolicySchema.parse(req.body);
    const policy = await prisma.leavePolicy.create({
      data: {
        name: data.name,
        leaveType: data.leaveType,
        maxDays: data.maxDays ?? null,
        accrualRate: data.accrualRate ?? (data.maxDays ? Math.round((data.maxDays / 12) * 100) / 100 : null),
        carryForward: data.carryForward ?? false,
        maxCarryForward: data.maxCarryForward ?? null,
        requiresApproval: data.requiresApproval ?? true,
        halfDayAllowed: data.halfDayAllowed ?? false,
        effectiveFrom: data.effectiveFrom ? new Date(data.effectiveFrom) : new Date(),
        companyId,
      },
    });
    res.status(201).json({ message: 'Leave policy created', policy });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to create leave policy' });
  }
};

export const updateLeavePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = leavePolicySchema.partial().parse(req.body);
    const existing = await prisma.leavePolicy.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Leave policy not found' });
    const policy = await prisma.leavePolicy.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.leaveType !== undefined ? { leaveType: data.leaveType } : {}),
        ...(data.maxDays !== undefined ? { maxDays: data.maxDays } : {}),
        ...(data.accrualRate !== undefined ? { accrualRate: data.accrualRate } : {}),
        ...(data.carryForward !== undefined ? { carryForward: data.carryForward } : {}),
        ...(data.maxCarryForward !== undefined ? { maxCarryForward: data.maxCarryForward } : {}),
        ...(data.requiresApproval !== undefined ? { requiresApproval: data.requiresApproval } : {}),
        ...(data.halfDayAllowed !== undefined ? { halfDayAllowed: data.halfDayAllowed } : {}),
        ...(data.effectiveFrom !== undefined ? { effectiveFrom: new Date(data.effectiveFrom) } : {}),
      },
    });
    res.json({ message: 'Leave policy updated', policy });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to update leave policy' });
  }
};

export const deleteLeavePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const existing = await prisma.leavePolicy.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Leave policy not found' });
    await prisma.leavePolicy.update({ where: { id: existing.id }, data: { isActive: false } });
    res.json({ message: 'Leave policy deleted' });
  } catch {
    res.status(500).json({ message: 'Failed to delete leave policy' });
  }
};

// ---------------------------------------------------------------------------
// Org chart
// ---------------------------------------------------------------------------

/**
 * Flat list of active employees with reporting links; the client builds the
 * tree. Available to every authenticated member of the company (names, titles
 * and departments only — no salary or contact data).
 */
export const getOrgChart = async (req: AuthRequest, res: Response) => {
  try {
    const employees = await prisma.employee.findMany({
      where: { ...companyWhere(req), isActive: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeId: true,
        managerId: true,
        designation: { select: { name: true } },
        department: { select: { id: true, name: true } },
        user: { select: { role: true } },
      },
      orderBy: [{ joiningDate: 'asc' }],
    });
    res.json({
      employees: employees.map((e) => ({
        id: e.id,
        name: `${e.firstName} ${e.lastName}`,
        employeeId: e.employeeId,
        managerId: e.managerId,
        designation: e.designation?.name || null,
        department: e.department?.name || null,
        departmentId: e.department?.id || null,
        role: e.user?.role || 'EMPLOYEE',
      })),
    });
  } catch {
    res.status(500).json({ message: 'Failed to load org chart' });
  }
};
