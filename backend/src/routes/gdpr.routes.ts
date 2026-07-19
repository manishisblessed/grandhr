import express from 'express';
import { authenticate } from '../middleware/auth.middleware';
import {
  exportMyData,
  exportEmployeeData,
  eraseEmployeeData,
} from '../controllers/gdpr.controller';

const router = express.Router();

// Self-service export for the authenticated user.
router.get('/export', authenticate, exportMyData);

// HR/admin export + erasure for a specific employee (role checks in controller).
router.get('/export/:employeeId', authenticate, exportEmployeeData);
router.delete('/employees/:employeeId', authenticate, eraseEmployeeData);

export default router;
