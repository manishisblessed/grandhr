import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { z } from 'zod';
import { sendRenderedEmail } from '../utils/email.util';
import { renderPayslipReadyEmail } from '../utils/email-templates';
import { createNotificationHelper } from './notification.controller';
import prisma, { toNumber } from '../lib/prisma';
import { companyWhere, employeeCompanyWhere, findEmployeeInScope, ownsCompany } from '../utils/scope';
import { clampLimit } from '../utils/pagination';
import { PayrollService } from '../modules/payroll/services/payroll.service';
import { applyPayrollEdit, payrollBreakdown } from '../utils/payrollMath';

const MONTH_LABELS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const monthLabel = (month: number, year: number) =>
  `${MONTH_LABELS[Math.max(0, Math.min(11, month - 1))]} ${year}`;

/**
 * Notify the employee that their payslip is ready: in-app notification +
 * branded email. Best-effort, never throws.
 */
const notifyPayslipReady = async (payrollId: string) => {
  try {
    const payroll = await prisma.payroll.findUnique({
      where: { id: payrollId },
      include: {
        employee: {
          include: {
            user: { select: { id: true, email: true } },
          },
        },
      },
    });
    if (!payroll || !payroll.employee.user) return;

    const employeeName = `${payroll.employee.firstName} ${payroll.employee.lastName}`.trim();
    const label = monthLabel(payroll.month, payroll.year);

    await createNotificationHelper(
      payroll.employee.user.id,
      `Payslip ready · ${label}`,
      `Your payslip for ${label} is now available. Net pay: ₹${Math.round(toNumber(payroll.netSalary)).toLocaleString('en-IN')}.`,
      'SUCCESS',
      '/employee/salary',
    );

    const money = payrollBreakdown(payroll);
    const rendered = renderPayslipReadyEmail({
      employeeName,
      monthLabel: label,
      grossPay: money.gross,
      totalDeductions: money.totalDeductions,
      netSalary: money.net,
    });

    sendRenderedEmail(payroll.employee.user.email, rendered).catch((err) =>
      console.error('Failed to send payslip-ready email:', err),
    );
  } catch (error: any) {
    console.error('notifyPayslipReady failed:', error?.message || error);
  }
};

const createPayrollSchema = z.object({
  employeeId: z.string(),
  month: z.number().min(1).max(12),
  year: z.number(),
  baseSalary: z.number(),
  allowances: z.number().optional(),
  deductions: z.number().optional(),
  tax: z.number().optional(),
  notes: z.string().optional(),
});

export const createPayroll = async (req: AuthRequest, res: Response) => {
  try {
    const data = createPayrollSchema.parse(req.body);
    const { employeeId, month, year, baseSalary, allowances = 0, deductions = 0, tax = 0 } = data;

    // The target employee must belong to the caller's tenant.
    const employee = await findEmployeeInScope(req, employeeId);
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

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

    if (existing) {
      return res.status(400).json({ message: 'Payroll already exists for this month' });
    }

    const netSalary = baseSalary + allowances - deductions - tax;

    const payroll = await prisma.payroll.create({
      data: {
        employeeId,
        month,
        year,
        baseSalary,
        allowances,
        deductions,
        tax,
        netSalary,
        notes: data.notes,
      },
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
    });

    res.status(201).json({
      message: 'Payroll created successfully',
      payroll,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to create payroll' });
  }
};

export const generatePayroll = async (req: AuthRequest, res: Response) => {
  try {
    const { month, year } = req.body;

    if (!month || !year) {
      return res.status(400).json({ message: 'Month and year are required' });
    }

    // Get all active employees scoped to the requesting user's company
    const employees = await prisma.employee.findMany({
      where: {
        isActive: true,
        ...companyWhere(req),
      },
      select: { id: true },
    });

    const payrolls: any[] = [];
    const skipped: { employeeId: string; reason: string }[] = [];

    for (const employee of employees) {
      try {
        // Run the engine: salary structure (or flat salary) + payable-days
        // pro-rating + statutory PF/ESI/PT/TDS. It refreshes the attendance
        // summary itself and skips locked payrolls.
        const payroll = await PayrollService.calculatePayroll(
          employee.id,
          Number(month),
          Number(year),
        );
        payrolls.push(payroll);
      } catch (error: any) {
        skipped.push({ employeeId: employee.id, reason: error?.message || 'error' });
      }
    }

    res.json({
      message: `Generated ${payrolls.length} payroll records${
        skipped.length ? `, skipped ${skipped.length}` : ''
      }`,
      payrolls,
      skipped,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to generate payroll' });
  }
};

export const getPayrolls = async (req: AuthRequest, res: Response) => {
  try {
    const { month, year, employeeId, page = '1', limit = '10' } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = clampLimit(limit);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (month) where.month = parseInt(month as string);
    if (year) where.year = parseInt(year as string);
    if (employeeId) where.employeeId = employeeId;
    Object.assign(where, employeeCompanyWhere(req));

    const [payrolls, total] = await Promise.all([
      prisma.payroll.findMany({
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
            },
          },
        },
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
      }),
      prisma.payroll.count({ where }),
    ]);

    res.json({
      payrolls,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch payrolls' });
  }
};

export const getMyPayrolls = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { page = '1', limit = '12' } = req.query;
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

    const [payrolls, total] = await Promise.all([
      prisma.payroll.findMany({
        where: { employeeId: user.employee.id },
        skip,
        take: limitNum,
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
      }),
      prisma.payroll.count({ where: { employeeId: user.employee.id } }),
    ]);

    res.json({
      payrolls,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch payrolls' });
  }
};

export const getPayrollById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.userId!;
    const userRole = req.userRole!;

    const payroll = await prisma.payroll.findUnique({
      where: { id },
      include: {
        employee: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
              },
            },
          },
        },
      },
    });

    if (!payroll) {
      return res.status(404).json({ message: 'Payroll not found' });
    }

    // Company ownership check
    if (!ownsCompany(req, payroll.employee.companyId)) {
      return res.status(404).json({ message: 'Payroll not found' });
    }

    // Own payroll, or a role with payroll permissions. Managers have none
    // (no PAYROLL_VIEW), so they can't read a colleague's pay by id either.
    const HR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];
    if (!HR_ROLES.includes(userRole) && payroll.employee.userId !== userId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json({ payroll });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to fetch payroll' });
  }
};

const updatePayrollSchema = z.object({
  status: z.string().optional(),
  baseSalary: z.number().optional(),
  allowances: z.number().optional(),
  deductions: z.number().optional(),
  tax: z.number().optional(),
  pf: z.number().optional(),
  esi: z.number().optional(),
  pt: z.number().optional(),
  tds: z.number().optional(),
  // The web editor sends null for "no notes".
  notes: z.string().nullable().optional(),
});

export const updatePayroll = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const updateData = updatePayrollSchema.parse(req.body);

    const previous = await prisma.payroll.findUnique({
      where: { id },
      include: { employee: { select: { companyId: true } } },
    });
    if (!previous) {
      return res.status(404).json({ message: 'Payroll not found' });
    }

    // Company ownership check
    if (!ownsCompany(req, previous.employee.companyId)) {
      return res.status(404).json({ message: 'Payroll not found' });
    }

    // Locked check
    if (previous.isLocked) {
      return res.status(400).json({ message: 'This payroll record is locked and cannot be modified' });
    }

    // Amounts are re-derived only when one actually changes, and in the row's
    // own shape (see utils/payrollMath). The web editor resends every figure
    // on a status-only save; recomputing a generated row with the itemised
    // formula used to inflate net pay by the allowances and statutory lines.
    const { baseSalary, allowances, deductions, tax, pf, esi, pt, tds, ...otherFields } = updateData;
    const amounts = applyPayrollEdit(previous, { baseSalary, allowances, deductions, tax, pf, esi, pt, tds });
    const financialUpdate: any = { ...otherFields, ...(amounts || {}) };
    if (updateData.status === 'PAID' && previous.status !== 'PAID' && !previous.paidDate) {
      financialUpdate.paidDate = new Date();
    }

    const payroll = await prisma.payroll.update({
      where: { id },
      data: financialUpdate,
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

    // When a payslip is finalised (PAID), send the employee a notification + email.
    const becamePaid = previous.status !== 'PAID' && payroll.status === 'PAID';
    if (becamePaid) {
      void notifyPayslipReady(payroll.id);
    }

    res.json({
      message: becamePaid
        ? 'Payroll marked as paid — the employee has been notified.'
        : 'Payroll updated successfully',
      payroll,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation error', errors: error.errors });
    }
    res.status(500).json({ message: error.message || 'Failed to update payroll' });
  }
};

// ---------------------------------------------------------------------------
// Payroll lock (P4): a locked payroll is immutable — recalculation and edits
// refuse it. Lock after review/payment so later attendance edits can't change
// paid amounts.
// ---------------------------------------------------------------------------

const findPayrollInScope = async (req: AuthRequest, id: string) => {
  const payroll = await prisma.payroll.findUnique({
    where: { id },
    include: { employee: { select: { id: true, companyId: true, firstName: true, lastName: true } } },
  });
  if (!payroll || !ownsCompany(req, payroll.employee.companyId)) return null;
  return payroll;
};

export const lockPayrollById = async (req: AuthRequest, res: Response) => {
  try {
    const payroll = await findPayrollInScope(req, req.params.id);
    if (!payroll) return res.status(404).json({ message: 'Payroll not found' });
    if (payroll.isLocked) return res.status(400).json({ message: 'Payroll is already locked' });
    const updated = await prisma.payroll.update({
      where: { id: payroll.id },
      data: { isLocked: true, lockedAt: new Date(), lockedBy: req.userId || null },
    });
    res.json({ message: 'Payroll locked', payroll: updated });
  } catch {
    res.status(500).json({ message: 'Failed to lock payroll' });
  }
};

export const unlockPayrollById = async (req: AuthRequest, res: Response) => {
  try {
    const payroll = await findPayrollInScope(req, req.params.id);
    if (!payroll) return res.status(404).json({ message: 'Payroll not found' });
    if (!payroll.isLocked) return res.status(400).json({ message: 'Payroll is not locked' });
    const updated = await prisma.payroll.update({
      where: { id: payroll.id },
      data: { isLocked: false, lockedAt: null, lockedBy: null },
    });
    res.json({ message: 'Payroll unlocked', payroll: updated });
  } catch {
    res.status(500).json({ message: 'Failed to unlock payroll' });
  }
};

// ---------------------------------------------------------------------------
// Statutory settings (P4): per-company PF/ESI/PT/TDS configuration.
// ---------------------------------------------------------------------------

export const getStatutorySettings = async (req: AuthRequest, res: Response) => {
  try {
    const { getStatutoryConfig, PT_STATE_PRESETS, NEW_REGIME_SLABS, OLD_REGIME_SLABS, DEFAULT_STATUTORY_CONFIG } =
      await import('../services/statutory.service');
    const config = await getStatutoryConfig(req.companyId);
    res.json({
      config,
      presets: {
        ptStates: Object.entries(PT_STATE_PRESETS).map(([code, p]) => ({ code, label: p.label, slabs: p.slabs })),
        tdsRegimes: {
          NEW: { slabs: NEW_REGIME_SLABS, standardDeduction: 75000, rebateLimit: 1200000, cessRate: 0.04 },
          OLD: { slabs: OLD_REGIME_SLABS, standardDeduction: 50000, rebateLimit: 500000, cessRate: 0.04 },
        },
        defaults: DEFAULT_STATUTORY_CONFIG,
      },
    });
  } catch {
    res.status(500).json({ message: 'Failed to load statutory settings' });
  }
};

export const updateStatutorySettings = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.companyId) return res.status(400).json({ message: 'No company context for this account' });
    const { saveStatutoryConfig } = await import('../services/statutory.service');
    const config = await saveStatutoryConfig(req.companyId, req.body?.config ?? req.body);
    res.json({ message: 'Statutory settings saved. They apply to payrolls generated from now on.', config });
  } catch {
    res.status(500).json({ message: 'Failed to save statutory settings' });
  }
};

// ---------------------------------------------------------------------------
// Payslip PDF (P4, mobile parity): server-rendered payslip download.
// ---------------------------------------------------------------------------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const inr = (v: any): string => `Rs. ${toNumber(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const downloadPayslipPdf = async (req: AuthRequest, res: Response) => {
  try {
    const payroll = await prisma.payroll.findUnique({
      where: { id: req.params.id },
      include: {
        employee: {
          include: {
            user: { select: { id: true } },
            department: { select: { name: true } },
            designation: { select: { name: true } },
            company: { select: { name: true } },
          },
        },
      },
    });
    if (!payroll) return res.status(404).json({ message: 'Payroll not found' });

    const isOwn = payroll.employee.user?.id === req.userId;
    const isHr = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'].includes(req.userRole || '');
    if (!isOwn && (!isHr || !ownsCompany(req, payroll.employee.companyId))) {
      return res.status(404).json({ message: 'Payroll not found' });
    }

    const { renderTextToPdf } = await import('../services/pdf.service');
    const e = payroll.employee;
    const label = `${MONTH_NAMES[payroll.month - 1] || payroll.month} ${payroll.year}`;
    // Each amount once: generated rows already carry allowances inside gross
    // and PF/ESI/PT/TDS inside total deductions.
    const m = payrollBreakdown(payroll);
    const earnings =
      m.shape === 'gross'
        ? [
            `  Gross pay (attendance-adjusted): ${inr(m.gross)}`,
            ...(m.allowances > 0 ? [`    includes allowances of ${inr(m.allowances)} a month`] : []),
          ]
        : [
            `  Base salary: ${inr(payroll.baseSalary)}`,
            `  Allowances: ${inr(m.allowances)}`,
            `  Gross pay: ${inr(m.gross)}`,
          ];
    const lines = [
      `${e.company?.name || 'GrandHR'}`,
      `PAYSLIP — ${label}`,
      '',
      `Employee: ${e.firstName} ${e.lastName} (${e.employeeId})`,
      `Department: ${e.department?.name || '—'}    Designation: ${e.designation?.name || '—'}`,
      `Status: ${payroll.status}${payroll.paidDate ? `    Paid on: ${payroll.paidDate.toISOString().slice(0, 10)}` : ''}`,
      '',
      'EARNINGS',
      ...earnings,
      '',
      'DEDUCTIONS',
      `  Provident Fund (PF): ${inr(m.pf)}`,
      `  ESI: ${inr(m.esi)}`,
      `  Professional Tax: ${inr(m.pt)}`,
      `  TDS: ${inr(m.tds)}`,
      ...(m.incomeTax > 0 ? [`  Income tax: ${inr(m.incomeTax)}`] : []),
      ...(m.otherDeductions > 0 ? [`  Other deductions: ${inr(m.otherDeductions)}`] : []),
      `  Total deductions: ${inr(m.totalDeductions)}`,
      '',
      `NET PAY: ${inr(m.net)}`,
      '',
      // attendanceDays is the month's present-day count, not payable days.
      `Days present: ${payroll.attendanceDays ?? '—'}    Leave days: ${payroll.leaveDays ?? '—'}    Unpaid (LOP) days: ${payroll.lopDays ?? '—'}`,
      '',
      'This is a system-generated payslip and does not require a signature.',
    ].join('\n');

    const pdf = await renderTextToPdf(lines, {
      title: `Payslip ${label}`,
      companyName: e.company?.name || undefined,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="payslip-${payroll.year}-${String(payroll.month).padStart(2, '0')}.pdf"`);
    res.send(pdf);
  } catch {
    res.status(500).json({ message: 'Failed to generate payslip' });
  }
};

