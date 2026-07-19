import express from 'express';
import {
  clockIn,
  clockOut,
  getAttendance,
  getMyAttendance,
  getAttendanceByDate,
  updateAttendance,
  markAttendance,
  getMonthlySummary,
  generateMonthlySummaries,
} from '../controllers/attendance.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = express.Router();

const HR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR', 'MANAGER'] as const;

router.post('/clock-in', authenticate, clockIn);
router.post('/clock-out', authenticate, clockOut);
router.get('/my-attendance', authenticate, getMyAttendance);
router.get('/summary', authenticate, authorize(...HR_ROLES), getMonthlySummary);
router.post('/summary/generate', authenticate, authorize(...HR_ROLES), generateMonthlySummaries);
router.get('/employee/:employeeId', authenticate, authorize(...HR_ROLES), getAttendance);
router.get('/date/:date', authenticate, authorize(...HR_ROLES), getAttendanceByDate);
router.post('/mark', authenticate, authorize(...HR_ROLES), markAttendance);
router.put('/:id', authenticate, authorize(...HR_ROLES), updateAttendance);

export default router;

