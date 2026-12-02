import express from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware';
import {
  getLifecycleHistory,
  confirmEmployee,
  transferEmployee,
  promoteEmployee,
  resignEmployee,
  terminateEmployee,
} from '../controllers/lifecycle.controller';

const router = express.Router();

// Lifecycle actions change employment status and salaries: admin/HR only.
const ADMIN_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'] as const;

router.use(authenticate, authorize(...ADMIN_ROLES));

router.get('/:id/history', getLifecycleHistory);
router.post('/:id/confirm', confirmEmployee);
router.post('/:id/transfer', transferEmployee);
router.post('/:id/promote', promoteEmployee);
router.post('/:id/resign', resignEmployee);
router.post('/:id/terminate', terminateEmployee);

export default router;
