import express from 'express';
import {
  getAllEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getEmployeesByDepartment,
  resendCredentials,
  getEmployeeKyc,
  updateEmployeeKyc,
  bulkImportEmployees,
} from '../controllers/employee.controller';
import { authenticate, authorize, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

const HR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'] as const;

router.get('/', authenticate, requirePermission('EMPLOYEE_VIEW'), getAllEmployees);
router.get('/department/:department', authenticate, requirePermission('EMPLOYEE_VIEW'), getEmployeesByDepartment);
router.get('/:id', authenticate, getEmployeeById);
router.get('/:id/kyc', authenticate, getEmployeeKyc);
router.put('/:id/kyc', authenticate, requirePermission('EMPLOYEE_UPDATE'), updateEmployeeKyc);
router.post('/', authenticate, requirePermission('EMPLOYEE_CREATE'), createEmployee);
router.post('/bulk-import', authenticate, requirePermission('EMPLOYEE_CREATE'), bulkImportEmployees);
router.put('/:id', authenticate, requirePermission('EMPLOYEE_UPDATE'), updateEmployee);
router.delete('/:id', authenticate, requirePermission('EMPLOYEE_DELETE'), deleteEmployee);
router.post('/:id/resend-credentials', authenticate, authorize(...HR_ROLES), resendCredentials);

export default router;

