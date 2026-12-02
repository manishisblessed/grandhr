import express from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware';
import {
  listDepartments, createDepartment, updateDepartment, deleteDepartment,
  listDesignations, createDesignation, updateDesignation, deleteDesignation,
  listLocations, createLocation, updateLocation, deleteLocation,
  listShifts, createShift, updateShift, deleteShift,
  listHolidays, createHoliday, updateHoliday, deleteHoliday,
  listLeavePolicies, createLeavePolicy, updateLeavePolicy, deleteLeavePolicy,
  getOrgChart,
} from '../controllers/org.controller';

const router = express.Router();

// Reads: any authenticated company member (dropdowns, org chart, holiday list).
// Writes: admins/HR only.
const ADMIN_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'] as const;
const canManage = authorize(...ADMIN_ROLES);

router.use(authenticate);

router.get('/chart', getOrgChart);

router.get('/departments', listDepartments);
router.post('/departments', canManage, createDepartment);
router.put('/departments/:id', canManage, updateDepartment);
router.delete('/departments/:id', canManage, deleteDepartment);

router.get('/designations', listDesignations);
router.post('/designations', canManage, createDesignation);
router.put('/designations/:id', canManage, updateDesignation);
router.delete('/designations/:id', canManage, deleteDesignation);

router.get('/locations', listLocations);
router.post('/locations', canManage, createLocation);
router.put('/locations/:id', canManage, updateLocation);
router.delete('/locations/:id', canManage, deleteLocation);

router.get('/shifts', listShifts);
router.post('/shifts', canManage, createShift);
router.put('/shifts/:id', canManage, updateShift);
router.delete('/shifts/:id', canManage, deleteShift);

router.get('/holidays', listHolidays);
router.post('/holidays', canManage, createHoliday);
router.put('/holidays/:id', canManage, updateHoliday);
router.delete('/holidays/:id', canManage, deleteHoliday);

router.get('/leave-policies', listLeavePolicies);
router.post('/leave-policies', canManage, createLeavePolicy);
router.put('/leave-policies/:id', canManage, updateLeavePolicy);
router.delete('/leave-policies/:id', canManage, deleteLeavePolicy);

export default router;
