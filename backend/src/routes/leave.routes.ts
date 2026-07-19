import express from 'express';
import {
  applyLeave,
  getLeaves,
  getLeaveById,
  updateLeaveStatus,
  getEmployeeLeaves,
  getLeaveBalance,
  cancelLeave,
} from '../controllers/leave.controller';
import { authenticate, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

router.post('/', authenticate, applyLeave);
router.get('/', authenticate, getLeaves);
router.get('/my-leaves', authenticate, getEmployeeLeaves);
router.get('/balance', authenticate, getLeaveBalance);
router.get('/:id', authenticate, getLeaveById);
router.put('/:id/status', authenticate, requirePermission('LEAVE_APPROVE'), updateLeaveStatus);
router.post('/:id/cancel', authenticate, cancelLeave);

export default router;

