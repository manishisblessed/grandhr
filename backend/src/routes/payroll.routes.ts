import express from 'express';
import {
  createPayroll,
  getPayrolls,
  getPayrollById,
  getMyPayrolls,
  updatePayroll,
  generatePayroll,
} from '../controllers/payroll.controller';
import { authenticate, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

router.post('/', authenticate, requirePermission('PAYROLL_CREATE'), createPayroll);
router.post('/generate', authenticate, requirePermission('PAYROLL_CREATE'), generatePayroll);
router.get('/', authenticate, requirePermission('PAYROLL_VIEW'), getPayrolls);
router.get('/my-payrolls', authenticate, getMyPayrolls);
router.get('/:id', authenticate, getPayrollById);
router.put('/:id', authenticate, requirePermission('PAYROLL_UPDATE'), updatePayroll);

export default router;

