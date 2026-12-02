import express from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware';
import {
  listRequisitions, createRequisition, updateRequisition,
  listCandidates, createCandidate, getCandidate, updateCandidate,
  moveCandidateStage, scheduleInterview, recordInterviewFeedback,
  convertCandidate,
} from '../controllers/recruitment.controller';

const router = express.Router();

// Recruiting data (candidate salaries, feedback) is HR-level only; managers
// can read the pipeline to run their interviews.
const READ_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR', 'MANAGER'] as const;
const WRITE_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'] as const;

router.use(authenticate);

router.get('/requisitions', authorize(...READ_ROLES), listRequisitions);
router.post('/requisitions', authorize(...WRITE_ROLES), createRequisition);
router.put('/requisitions/:id', authorize(...WRITE_ROLES), updateRequisition);

router.get('/candidates', authorize(...READ_ROLES), listCandidates);
router.post('/candidates', authorize(...WRITE_ROLES), createCandidate);
router.get('/candidates/:id', authorize(...READ_ROLES), getCandidate);
router.put('/candidates/:id', authorize(...WRITE_ROLES), updateCandidate);
router.post('/candidates/:id/stage', authorize(...WRITE_ROLES), moveCandidateStage);
router.post('/candidates/:id/interviews', authorize(...WRITE_ROLES), scheduleInterview);
router.put('/candidates/interviews/:interviewId', authorize(...READ_ROLES), recordInterviewFeedback);
router.post('/candidates/:id/convert', authorize(...WRITE_ROLES), convertCandidate);

export default router;
