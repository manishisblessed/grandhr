import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import { sendEmployeeWelcomeEmail } from '../utils/email.util';
import prisma from '../lib/prisma';
import { encryptJson, decryptJson, maskSensitive } from '../utils/encryption';
import { companyWhere, findEmployeeInScope, ownsCompany } from '../utils/scope';
import { clampLimit } from '../utils/pagination';

const HR_LEVEL_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];

// Which roles each caller may grant when creating/importing users. HR must not
// be able to mint company admins (privilege escalation).
const ASSIGNABLE_ROLES: Record<string, string[]> = {
  SUPER_ADMIN: ['COMPANY_ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'],
  COMPANY_ADMIN: ['COMPANY_ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'],
  HR: ['HR', 'MANAGER', 'EMPLOYEE'],
};

function canAssignRole(callerRole: string | undefined, targetRole: string): boolean {
  return (ASSIGNABLE_ROLES[callerRole || ''] || []).includes(targetRole);
}

const kycSchema = z
  .object({
    panNumber: z.string().trim().max(20).optional(),
    aadhaarNumber: z.string().trim().max(20).optional(),
    bankAccountNumber: z.string().trim().max(40).optional(),
    bankName: z.string().trim().max(100).optional(),
    ifscCode: z.string().trim().max(20).optional(),
    uanNumber: z.string().trim().max(30).optional(),
    pfNumber: z.string().trim().max(30).optional(),
    esiNumber: z.string().trim().max(30).optional(),
    passportNumber: z.string().trim().max(30).optional(),
  })
  .strict();

// Fields that should be masked when returned to non-privileged viewers.
const MASKED_KYC_FIELDS = ['panNumber', 'aadhaarNumber', 'bankAccountNumber', 'passportNumber'];

function maskKyc(kyc: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...kyc };
  for (const f of MASKED_KYC_FIELDS) {
    if (out[f]) out[f] = maskSensitive(out[f]);
  }
  return out;
}

const createEmployeeSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  employeeId: z.string().optional(),
  phone: z.string().optional(),
  dateOfBirth: z.string().optional(),
  joiningDate: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  department: z.string().optional(),
  departmentId: z.string().optional(),
  designation: z.string().optional(),
  designationId: z.string().optional(),
  salary: z.number().optional(),
  managerId: z.string().optional(),
  role: z.enum(['COMPANY_ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']).optional(),
});

/** Generate a memorable but secure temp password (e.g. "Bright-Falcon-4291"). */
export const generateTempPassword = (): string => {
  const adjectives = ['Bright', 'Bold', 'Calm', 'Swift', 'Quiet', 'Brave', 'Wise', 'Kind', 'Sharp', 'Sunny'];
  const animals = ['Falcon', 'Otter', 'Tiger', 'Panda', 'Eagle', 'Lynx', 'Lion', 'Wolf', 'Hawk', 'Bear'];
  const a = adjectives[Math.floor(Math.random() * adjectives.length)];
  const b = animals[Math.floor(Math.random() * animals.length)];
  const n = String(Math.floor(1000 + Math.random() * 9000));
  return `${a}-${b}-${n}`;
};

export const getAllEmployees = async (req: AuthRequest, res: Response) => {
  try {
    const { page = '1', limit = '10', search, department } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = clampLimit(limit);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {
      isActive: true,
      ...companyWhere(req),
    };

    if (search) {
      where.OR = [
        { firstName: { contains: search as string, mode: 'insensitive' } },
        { lastName: { contains: search as string, mode: 'insensitive' } },
        { employeeId: { contains: search as string, mode: 'insensitive' } },
        { email: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    if (department) {
      where.departmentId = department;
    }

    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where,
        skip,
        take: limitNum,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              role: true,
            },
          },
          department: true,
          designation: true,
          manager: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeId: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.employee.count({ where }),
    ]);

    res.json({
      employees,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to fetch employees' });
  }
};

export const getEmployeeById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await prisma.employee.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
          },
        },
        department: true,
        designation: true,
        manager: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
          },
        },
        subordinates: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
          },
        },
      },
    });

    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    if (!ownsCompany(req, employee.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json({ employee });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to fetch employee' });
  }
};

export const createEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const data = createEmployeeSchema.parse(req.body);
    const { email, password: providedPassword, employeeId, role, department, designation, departmentId, designationId, ...employeeData } = data;

    if (role && !canAssignRole(req.userRole, role)) {
      return res.status(403).json({ message: `You are not allowed to assign the ${role} role` });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      return res.status(400).json({ message: 'A user with this email already exists' });
    }

    const tempPasswordGenerated = !providedPassword;
    const password = providedPassword || generateTempPassword();

    const hashedPassword = await bcrypt.hash(password, 12);
    const empId = employeeId || `EMP${Date.now()}`;
    const dateOfBirth = employeeData.dateOfBirth
      ? new Date(employeeData.dateOfBirth)
      : undefined;
    const joiningDate = employeeData.joiningDate
      ? new Date(employeeData.joiningDate)
      : undefined;

    // A manager reference must stay inside the caller's tenant.
    if (employeeData.managerId) {
      const manager = await findEmployeeInScope(req, employeeData.managerId);
      if (!manager) {
        return res.status(400).json({ message: 'Manager not found' });
      }
    }

    const resolvedDeptId = departmentId || undefined;
    const resolvedDesigId = designationId || undefined;

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashedPassword,
        role: (role as any) || 'EMPLOYEE',
        companyId: req.companyId || undefined,
        invitedBy: req.userId || undefined,
        invitedAt: new Date(),
        invited: true,
        employee: {
          create: {
            employeeId: empId,
            firstName: employeeData.firstName,
            lastName: employeeData.lastName,
            email: normalizedEmail,
            phone: employeeData.phone,
            address: employeeData.address,
            city: employeeData.city,
            state: employeeData.state,
            zipCode: employeeData.zipCode,
            country: employeeData.country,
            salary: employeeData.salary,
            dateOfBirth,
            joiningDate,
            companyId: req.companyId || undefined,
            managerId: employeeData.managerId || undefined,
            departmentId: resolvedDeptId,
            designationId: resolvedDesigId,
          },
        },
      },
      include: {
        employee: {
          include: {
            department: true,
            designation: true,
          },
        },
      },
    });

    const employeeName = `${employeeData.firstName} ${employeeData.lastName}`;
    sendEmployeeWelcomeEmail(
      email,
      employeeName,
      password,
      empId
    ).catch((emailError) => {
      console.error('Failed to send welcome email:', emailError);
    });

    res.status(201).json({
      message: tempPasswordGenerated
        ? 'Employee created. A temporary password has been emailed to them.'
        : 'Employee created successfully. Welcome email sent with credentials.',
      tempPasswordGenerated,
      employee: user.employee ? {
        ...user.employee,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
        },
      } : null,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to create employee' });
  }
};

/**
 * POST /api/employees/:id/resend-credentials
 * Generates a fresh temporary password for the employee and emails it.
 * Useful when an employee says "I never received my email" or "I lost my password".
 */
export const resendCredentials = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const employee = await prisma.employee.findUnique({
      where: { id },
      include: { user: true },
    });

    if (!employee || !employee.user) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    if (!ownsCompany(req, employee.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const newPassword = generateTempPassword();
    const hashed = await bcrypt.hash(newPassword, 12);

    await prisma.user.update({
      where: { id: employee.userId },
      data: { password: hashed },
    });

    sendEmployeeWelcomeEmail(
      employee.user.email,
      `${employee.firstName} ${employee.lastName}`,
      newPassword,
      employee.employeeId
    ).catch((err) => console.error('Failed to resend welcome email:', err));

    res.json({
      message: 'New credentials emailed to the employee.',
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to resend credentials' });
  }
};

const updateEmployeeSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().optional(),
  dateOfBirth: z.string().optional(),
  joiningDate: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  country: z.string().optional(),
  departmentId: z.string().optional().nullable(),
  designationId: z.string().optional().nullable(),
  salary: z.number().optional(),
  managerId: z.string().optional().nullable(),
  employmentStatus: z.string().optional(),
  emergencyContact: z.string().optional(),
  bloodGroup: z.string().optional(),
  avatar: z.string().optional(),
}).strict();

export const updateEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const updateData = updateEmployeeSchema.parse(req.body);

    const existing = await prisma.employee.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    if (!ownsCompany(req, existing.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (updateData.managerId) {
      const manager = await findEmployeeInScope(req, updateData.managerId);
      if (!manager) {
        return res.status(400).json({ message: 'Manager not found' });
      }
    }

    const data: any = { ...updateData };
    if (data.dateOfBirth) data.dateOfBirth = new Date(data.dateOfBirth);
    if (data.joiningDate) data.joiningDate = new Date(data.joiningDate);

    const employee = await prisma.employee.update({
      where: { id },
      data,
      include: {
        department: true,
        designation: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
          },
        },
      },
    });

    res.json({
      message: 'Employee updated successfully',
      employee,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: 'Failed to update employee' });
  }
};

export const deleteEmployee = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const existing = await prisma.employee.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    if (!ownsCompany(req, existing.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const employee = await prisma.employee.update({
      where: { id },
      data: { isActive: false },
    });

    if (employee.userId) {
      await prisma.user.update({
        where: { id: employee.userId },
        data: { isActive: false },
      });
    }

    res.json({
      message: 'Employee deactivated successfully',
      employee,
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to delete employee' });
  }
};

/**
 * GET /api/employees/:id/kyc
 * Returns the employee's KYC details (decrypted). HR-level roles see the full
 * values; the employee viewing their own record sees masked identifiers.
 * Anyone else is denied.
 */
export const getEmployeeKyc = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const employee = await prisma.employee.findUnique({
      where: { id },
      select: { id: true, companyId: true, userId: true, kycDetails: true },
    });
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    // Tenant scoping.
    if (!ownsCompany(req, employee.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const isHr = HR_LEVEL_ROLES.includes(req.userRole || '');
    const isSelf = employee.userId === req.userId;
    if (!isHr && !isSelf) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const kyc = decryptJson<Record<string, any>>(employee.kycDetails) || {};
    // The employee viewing their own record only gets masked identifiers.
    res.json({ kyc: isHr ? kyc : maskKyc(kyc) });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch KYC details' });
  }
};

/**
 * PUT /api/employees/:id/kyc
 * Upserts the employee's KYC details, encrypting them at rest.
 */
export const updateEmployeeKyc = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const incoming = kycSchema.parse(req.body);

    const employee = await prisma.employee.findUnique({
      where: { id },
      select: { id: true, companyId: true, kycDetails: true },
    });
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (!ownsCompany(req, employee.companyId)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Merge with any existing values so partial updates don't wipe other fields.
    const existing = decryptJson<Record<string, any>>(employee.kycDetails) || {};
    const merged = { ...existing, ...incoming };

    await prisma.employee.update({
      where: { id },
      data: { kycDetails: encryptJson(merged) as any },
    });

    res.json({ message: 'KYC details updated', kyc: maskKyc(merged) });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to update KYC details' });
  }
};

/**
 * Minimal RFC-4180-ish CSV parser: handles quoted fields, escaped quotes ("")
 * and commas/newlines inside quotes. Returns an array of row objects keyed by
 * the (lower-cased, trimmed) header row. No external dependency.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
    return obj;
  });
}

const bulkRowSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  employeeId: z.string().optional(),
  phone: z.string().optional(),
  salary: z.union([z.string(), z.number()]).optional(),
  role: z.enum(['COMPANY_ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']).optional(),
  departmentId: z.string().optional(),
  designationId: z.string().optional(),
  joiningDate: z.string().optional(),
});

/**
 * POST /api/employees/bulk-import
 * Accepts either { csv: string } or { employees: [...] } and creates employees
 * row-by-row so one bad row never blocks the rest. Returns a per-row report.
 */
export const bulkImportEmployees = async (req: AuthRequest, res: Response) => {
  try {
    let rawRows: Record<string, any>[] = [];
    if (typeof req.body?.csv === 'string') {
      rawRows = parseCsv(req.body.csv);
    } else if (Array.isArray(req.body?.employees)) {
      rawRows = req.body.employees;
    } else {
      return res.status(400).json({ message: 'Provide a "csv" string or an "employees" array' });
    }

    if (rawRows.length === 0) return res.status(400).json({ message: 'No rows to import' });
    if (rawRows.length > 1000) {
      return res.status(400).json({ message: 'Import is limited to 1000 rows at a time' });
    }

    const results: Array<{ row: number; email?: string; status: 'created' | 'skipped' | 'failed'; message?: string }> = [];
    const seenEmails = new Set<string>();
    let created = 0;

    for (let i = 0; i < rawRows.length; i++) {
      const rowNum = i + 2; // +1 for header, +1 for 1-based
      try {
        const parsed = bulkRowSchema.parse(rawRows[i]);
        const email = parsed.email.trim().toLowerCase();

        if (seenEmails.has(email)) {
          results.push({ row: rowNum, email, status: 'skipped', message: 'Duplicate email within file' });
          continue;
        }
        seenEmails.add(email);

        if (parsed.role && !canAssignRole(req.userRole, parsed.role)) {
          results.push({ row: rowNum, email, status: 'failed', message: `Not allowed to assign the ${parsed.role} role` });
          continue;
        }

        const existingUser = await prisma.user.findUnique({ where: { email } });
        if (existingUser) {
          results.push({ row: rowNum, email, status: 'skipped', message: 'User already exists' });
          continue;
        }

        const password = generateTempPassword();
        const hashedPassword = await bcrypt.hash(password, 12);
        const empId = parsed.employeeId || `EMP${Date.now()}${i}`;
        const salary = parsed.salary != null && parsed.salary !== ''
          ? Number(parsed.salary)
          : undefined;

        const user = await prisma.user.create({
          data: {
            email,
            password: hashedPassword,
            role: (parsed.role as any) || 'EMPLOYEE',
            companyId: req.companyId || undefined,
            invitedBy: req.userId || undefined,
            invitedAt: new Date(),
            invited: true,
            employee: {
              create: {
                employeeId: empId,
                firstName: parsed.firstName,
                lastName: parsed.lastName,
                email,
                phone: parsed.phone || undefined,
                salary: Number.isFinite(salary) ? salary : undefined,
                joiningDate: parsed.joiningDate ? new Date(parsed.joiningDate) : undefined,
                companyId: req.companyId || undefined,
                departmentId: parsed.departmentId || undefined,
                designationId: parsed.designationId || undefined,
              },
            },
          },
        });

        created++;
        results.push({ row: rowNum, email, status: 'created' });

        sendEmployeeWelcomeEmail(email, `${parsed.firstName} ${parsed.lastName}`, password, empId).catch(
          (err) => console.error('[bulk-import] welcome email failed:', err?.message),
        );
        void user;
      } catch (err: any) {
        const message = err instanceof z.ZodError
          ? err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ')
          : err?.message || 'Failed to create';
        results.push({ row: rowNum, email: rawRows[i]?.email, status: 'failed', message });
      }
    }

    res.json({
      message: `Imported ${created} of ${rawRows.length} rows`,
      summary: {
        total: rawRows.length,
        created,
        skipped: results.filter((r) => r.status === 'skipped').length,
        failed: results.filter((r) => r.status === 'failed').length,
      },
      results,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Bulk import failed' });
  }
};

export const getEmployeesByDepartment = async (req: AuthRequest, res: Response) => {
  try {
    const { department } = req.params;

    const employees = await prisma.employee.findMany({
      where: {
        departmentId: department,
        isActive: true,
        // Scope to caller's company (unless platform super-admin).
        ...(req.userRole === 'SUPER_ADMIN' && !req.companyId
          ? {}
          : { companyId: req.companyId || '__no_company__' }),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
          },
        },
      },
    });

    res.json({ employees });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch employees' });
  }
};

