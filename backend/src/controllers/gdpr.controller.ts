import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { decryptJson } from '../utils/encryption';
import { recordSecurityEvent } from '../services/audit.service';

const HR_LEVEL_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];
const ADMIN_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN'];

/**
 * Assemble a full personal-data export for one employee: their profile plus all
 * records that reference them (attendance, leave, payroll, documents,
 * notifications). KYC is decrypted so the subject receives their own data.
 */
async function buildExport(employeeId: string) {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      user: { select: { id: true, email: true, role: true, createdAt: true, lastLogin: true } },
      department: { select: { name: true } },
      designation: { select: { name: true } },
    },
  });
  if (!employee) return null;

  const [attendance, leaves, payrolls, documents, generatedDocuments, notifications] =
    await Promise.all([
      prisma.attendance.findMany({ where: { employeeId }, orderBy: { date: 'desc' } }),
      prisma.leave.findMany({ where: { employeeId }, orderBy: { createdAt: 'desc' } }),
      prisma.payroll.findMany({ where: { employeeId }, orderBy: [{ year: 'desc' }, { month: 'desc' }] }),
      prisma.document.findMany({ where: { employeeId } }),
      prisma.generatedDocument.findMany({ where: { employeeId } }),
      employee.userId
        ? prisma.notification.findMany({ where: { userId: employee.userId }, orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
    ]);

  const { kycDetails, ...profile } = employee as any;

  return {
    exportedAt: new Date().toISOString(),
    subject: 'employee-personal-data',
    profile,
    kyc: decryptJson(kycDetails) || null,
    attendance,
    leaves,
    payrolls,
    documents,
    generatedDocuments,
    notifications,
  };
}

/**
 * GET /api/gdpr/export
 * The authenticated user downloads their own personal data (JSON).
 */
export const exportMyData = async (req: AuthRequest, res: Response) => {
  try {
    const employee = await prisma.employee.findFirst({ where: { userId: req.userId! } });
    if (!employee) return res.status(404).json({ message: 'No employee profile found' });

    const data = await buildExport(employee.id);
    recordSecurityEvent(req, 'DATA_EXPORT', {
      userId: req.userId,
      companyId: req.companyId,
      entityId: employee.id,
    });

    res.setHeader('Content-Disposition', 'attachment; filename="my-data-export.json"');
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(data, null, 2));
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to export data' });
  }
};

/**
 * GET /api/gdpr/export/:employeeId
 * HR/admin exports a specific employee's personal data (company-scoped).
 */
export const exportEmployeeData = async (req: AuthRequest, res: Response) => {
  try {
    if (!HR_LEVEL_ROLES.includes(req.userRole || '')) {
      return res.status(403).json({ message: 'Insufficient permissions' });
    }
    const { employeeId } = req.params;
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (req.companyId && employee.companyId && employee.companyId !== req.companyId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const data = await buildExport(employeeId);
    recordSecurityEvent(req, 'DATA_EXPORT', {
      userId: req.userId,
      companyId: req.companyId,
      entityId: employeeId,
    });

    res.setHeader('Content-Disposition', `attachment; filename="employee-${employeeId}-export.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(data, null, 2));
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to export data' });
  }
};

/**
 * DELETE /api/gdpr/employees/:employeeId
 * Right to erasure. We ANONYMISE rather than hard-delete: statutory records
 * (payroll, attendance, audit) must be retained by law, so we scrub PII, break
 * the login, and mark the account erased. This satisfies GDPR erasure while
 * preserving legally-required aggregates.
 */
export const eraseEmployeeData = async (req: AuthRequest, res: Response) => {
  try {
    if (!ADMIN_ROLES.includes(req.userRole || '')) {
      return res.status(403).json({ message: 'Only a company admin can erase employee data' });
    }
    const { employeeId } = req.params;
    const { confirm } = req.body || {};
    if (confirm !== true) {
      return res.status(400).json({ message: 'Set { "confirm": true } to proceed with erasure' });
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    if (req.companyId && employee.companyId && employee.companyId !== req.companyId) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const anonId = employeeId.slice(-6);
    const placeholderEmail = `erased+${employeeId}@deleted.local`;

    await prisma.$transaction(async (tx) => {
      await tx.employee.update({
        where: { id: employeeId },
        data: {
          firstName: 'Redacted',
          lastName: `User-${anonId}`,
          middleName: null,
          phone: null,
          alternatePhone: null,
          email: placeholderEmail,
          address: null,
          city: null,
          state: null,
          zipCode: null,
          dateOfBirth: null,
          gender: null,
          maritalStatus: null,
          kycDetails: null as any,
          customFields: null as any,
          isActive: false,
          exitDate: new Date(),
          exitReason: 'GDPR erasure',
        },
      });

      if (employee.userId) {
        await tx.user.update({
          where: { id: employee.userId },
          data: {
            email: placeholderEmail,
            isActive: false,
            // Invalidate every existing session/token for this user.
            tokenVersion: { increment: 1 },
            mfaEnabled: false,
            mfaSecret: null,
            mfaRecoveryCodes: undefined,
          },
        });
      }

      // Remove device push tokens so no further notifications reach them.
      if (employee.userId) {
        await tx.devicePushToken.deleteMany({ where: { userId: employee.userId } }).catch(() => {});
        await tx.pushSubscription.deleteMany({ where: { userId: employee.userId } }).catch(() => {});
      }
    });

    recordSecurityEvent(req, 'ACCOUNT_ERASURE', {
      userId: req.userId,
      companyId: req.companyId,
      entityId: employeeId,
    });

    res.json({ message: 'Employee personal data has been erased (statutory records retained in anonymised form).' });
  } catch (error: any) {
    res.status(500).json({ message: error.message || 'Failed to erase employee data' });
  }
};
