import express from 'express';
import {
  getTickets,
  createTicket,
  getTicket,
  replyTicket,
  updateTicketStatus,
  submitContactForm,
} from '../controllers/support.controller';
import { authenticate } from '../middleware/auth.middleware';
import { sensitiveLimiter } from '../middleware/rateLimiter.middleware';

const router = express.Router();

// Public landing-page contact form (no auth, heavily rate-limited).
router.post('/contact', sensitiveLimiter, submitContactForm);

router.get('/', authenticate, getTickets);
router.post('/', authenticate, createTicket);
router.get('/:id', authenticate, getTicket);
router.post('/:id/reply', authenticate, replyTicket);
router.patch('/:id/status', authenticate, updateTicketStatus);

export default router;

