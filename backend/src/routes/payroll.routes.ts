import express from 'express';
import {
  createPayroll,
  getPayrolls,
  getPayrollById,
  getMyPayrolls,
  updatePayroll,
  generatePayroll,
  lockPayrollById,
  unlockPayrollById,
  getStatutorySettings,
  updateStatutorySettings,
  downloadPayslipPdf,
} from '../controllers/payroll.controller';
import { authenticate, authorize, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

router.post('/', authenticate, requirePermission('PAYROLL_CREATE'), createPayroll);
router.post('/generate', authenticate, requirePermission('PAYROLL_CREATE'), generatePayroll);
router.get('/', authenticate, requirePermission('PAYROLL_VIEW'), getPayrolls);
router.get('/my-payrolls', authenticate, getMyPayrolls);

// Statutory (India) settings — must be registered before '/:id'.
router.get('/statutory', authenticate, authorize('SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'), getStatutorySettings);
router.put('/statutory', authenticate, authorize('SUPER_ADMIN', 'COMPANY_ADMIN'), updateStatutorySettings);

router.get('/:id', authenticate, getPayrollById);
router.put('/:id', authenticate, requirePermission('PAYROLL_UPDATE'), updatePayroll);

// Lock/unlock (P4): lock after review; unlock is admin-only.
router.post('/:id/lock', authenticate, authorize('SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'), lockPayrollById);
router.post('/:id/unlock', authenticate, authorize('SUPER_ADMIN', 'COMPANY_ADMIN'), unlockPayrollById);

// Server-rendered payslip PDF (web + mobile parity).
router.get('/:id/payslip.pdf', authenticate, downloadPayslipPdf);

export default router;
