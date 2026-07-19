import express from 'express';
import { registerCompany } from '../controllers/company.controller';
import { authLimiter } from '../middleware/rateLimiter.middleware';
import { verifyCaptcha } from '../middleware/captcha.middleware';

const router = express.Router();

router.post('/register', authLimiter, verifyCaptcha, registerCompany);

export default router;

