import { Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { companyWhere } from '../utils/scope';
import { clampLimit } from '../utils/pagination';
import { sendEmployeeWelcomeEmail } from '../utils/email.util';
import { generateTempPassword } from './employee.controller';

/**
 * Recruitment / ATS (P4): job requisitions, a staged candidate pipeline,
 * interviews, and candidate → employee conversion ("hiring" end of
 * hiring-to-firing). All queries are tenant-scoped; routes restrict access to
 * SUPER_ADMIN / COMPANY_ADMIN / HR (+ MANAGER for reads).
 */

export const PIPELINE_STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'] as const;

const requireCompany = (req: AuthRequest, res: Response): string | null => {
  if (!req.companyId) {
    res.status(400).json({ message: 'No company context for this account' });
    return null;
  }
  return req.companyId;
};

// ---------------------------------------------------------------------------
// Job requisitions
// ---------------------------------------------------------------------------

const requisitionSchema = z.object({
  title: z.string().trim().min(1).max(150),
  department: z.string().trim().max(100).optional().nullable(),
  location: z.string().trim().max(100).optional().nullable(),
  jobType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN']).default('FULL_TIME'),
  experience: z.string().trim().max(60).optional().nullable(),
  description: z.string().trim().max(5000).optional().nullable(),
  requirements: z.string().trim().max(5000).optional().nullable(),
  openings: z.number().int().min(1).max(500).default(1),
});

export const listRequisitions = async (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.query;
    const requisitions = await prisma.jobRequisition.findMany({
      where: {
        ...companyWhere(req),
        ...(status ? { status: String(status) } : {}),
      },
      include: { _count: { select: { candidates: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ requisitions });
  } catch {
    res.status(500).json({ message: 'Failed to load job requisitions' });
  }
};

export const createRequisition = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = requisitionSchema.parse(req.body);
    const requisition = await prisma.jobRequisition.create({
      data: { ...data, companyId, createdBy: req.userId || 'system', status: 'OPEN' },
    });
    res.status(201).json({ message: 'Job requisition created', requisition });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to create job requisition' });
  }
};

export const updateRequisition = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = requisitionSchema.partial().extend({
      status: z.enum(['OPEN', 'ON_HOLD', 'FILLED', 'CLOSED']).optional(),
    }).parse(req.body);
    const existing = await prisma.jobRequisition.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Job requisition not found' });
    const requisition = await prisma.jobRequisition.update({ where: { id: existing.id }, data });
    res.json({ message: 'Job requisition updated', requisition });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to update job requisition' });
  }
};

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

const candidateSchema = z.object({
  jobRequisitionId: z.string().optional().nullable(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(30).optional().nullable(),
  resumeUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal('')),
  source: z.string().trim().max(80).optional().nullable(),
  experience: z.number().min(0).max(60).optional().nullable(),
  currentSalary: z.number().min(0).optional().nullable(),
  expectedSalary: z.number().min(0).optional().nullable(),
  noticePeriod: z.number().int().min(0).max(365).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

export const listCandidates = async (req: AuthRequest, res: Response) => {
  try {
    const { stage, jobRequisitionId, search, page = '1', limit = '50' } = req.query;
    const limitNum = clampLimit(limit, 50, 200);
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const where: any = {
      ...companyWhere(req),
      ...(stage ? { currentStage: String(stage) } : {}),
      ...(jobRequisitionId ? { jobRequisitionId: String(jobRequisitionId) } : {}),
    };
    if (search) {
      where.OR = [
        { firstName: { contains: String(search), mode: 'insensitive' } },
        { lastName: { contains: String(search), mode: 'insensitive' } },
        { email: { contains: String(search), mode: 'insensitive' } },
      ];
    }
    const [candidates, total] = await Promise.all([
      prisma.candidate.findMany({
        where,
        include: {
          jobRequisition: { select: { id: true, title: true } },
          interviews: { orderBy: { scheduledAt: 'desc' }, take: 3 },
        },
        orderBy: { createdAt: 'desc' },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.candidate.count({ where }),
    ]);
    res.json({ candidates, total, stages: PIPELINE_STAGES });
  } catch {
    res.status(500).json({ message: 'Failed to load candidates' });
  }
};

export const createCandidate = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = candidateSchema.parse(req.body);
    if (data.jobRequisitionId) {
      const job = await prisma.jobRequisition.findFirst({ where: { id: data.jobRequisitionId, companyId } });
      if (!job) return res.status(400).json({ message: 'Job requisition not found' });
    }
    const candidate = await prisma.candidate.create({
      data: {
        ...data,
        resumeUrl: data.resumeUrl || null,
        jobRequisitionId: data.jobRequisitionId || null,
        companyId,
        currentStage: 'APPLIED',
        status: 'ACTIVE',
      },
    });
    await prisma.candidateStageHistory.create({
      data: { candidateId: candidate.id, toStage: 'APPLIED', changedBy: req.userId || null },
    });
    res.status(201).json({ message: 'Candidate added', candidate });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to add candidate' });
  }
};

export const updateCandidate = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = candidateSchema.partial().parse(req.body);
    const existing = await prisma.candidate.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Candidate not found' });
    const candidate = await prisma.candidate.update({
      where: { id: existing.id },
      data: { ...data, resumeUrl: data.resumeUrl === '' ? null : data.resumeUrl },
    });
    res.json({ message: 'Candidate updated', candidate });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to update candidate' });
  }
};

export const getCandidate = async (req: AuthRequest, res: Response) => {
  try {
    const candidate = await prisma.candidate.findFirst({
      where: { id: req.params.id, ...companyWhere(req) },
      include: {
        jobRequisition: { select: { id: true, title: true } },
        interviews: { orderBy: { scheduledAt: 'desc' } },
        stageHistory: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
    res.json({ candidate });
  } catch {
    res.status(500).json({ message: 'Failed to load candidate' });
  }
};

export const moveCandidateStage = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const { stage, notes } = z.object({
      stage: z.enum(PIPELINE_STAGES),
      notes: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    const existing = await prisma.candidate.findFirst({ where: { id: req.params.id, companyId } });
    if (!existing) return res.status(404).json({ message: 'Candidate not found' });
    if (existing.currentStage === 'HIRED' && existing.convertedToEmployeeId) {
      return res.status(400).json({ message: 'Candidate has already been converted to an employee' });
    }
    if (stage === 'HIRED') {
      return res.status(400).json({ message: 'Use the convert endpoint to hire a candidate' });
    }
    const candidate = await prisma.candidate.update({
      where: { id: existing.id },
      data: { currentStage: stage, status: stage === 'REJECTED' ? 'REJECTED' : 'ACTIVE' },
    });
    await prisma.candidateStageHistory.create({
      data: {
        candidateId: existing.id,
        fromStage: existing.currentStage,
        toStage: stage,
        changedBy: req.userId || null,
        notes: notes || null,
      },
    });
    res.json({ message: `Candidate moved to ${stage}`, candidate });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to move candidate' });
  }
};

// ---------------------------------------------------------------------------
// Interviews
// ---------------------------------------------------------------------------

const interviewSchema = z.object({
  type: z.enum(['PHONE', 'VIDEO', 'ONSITE', 'TECHNICAL', 'HR', 'FINAL']).default('VIDEO'),
  scheduledAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'),
  duration: z.number().int().min(10).max(480).default(60),
  interviewerIds: z.array(z.string()).max(10).default([]),
  location: z.string().trim().max(200).optional().nullable(),
  meetingLink: z.string().trim().url().max(500).optional().nullable().or(z.literal('')),
});

export const scheduleInterview = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = interviewSchema.parse(req.body);
    const candidate = await prisma.candidate.findFirst({ where: { id: req.params.id, companyId } });
    if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
    const interview = await prisma.interview.create({
      data: {
        candidateId: candidate.id,
        type: data.type,
        scheduledAt: new Date(data.scheduledAt),
        duration: data.duration,
        interviewerIds: data.interviewerIds,
        location: data.location || null,
        meetingLink: data.meetingLink || null,
        status: 'SCHEDULED',
      },
    });
    res.status(201).json({ message: 'Interview scheduled', interview });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to schedule interview' });
  }
};

export const recordInterviewFeedback = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const { feedback, rating, notes, status } = z.object({
      feedback: z.string().trim().max(5000).optional(),
      rating: z.number().int().min(1).max(5).optional(),
      notes: z.string().trim().max(2000).optional(),
      status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
    }).parse(req.body);
    const interview = await prisma.interview.findFirst({
      where: { id: req.params.interviewId, candidate: { companyId } },
    });
    if (!interview) return res.status(404).json({ message: 'Interview not found' });
    const updated = await prisma.interview.update({
      where: { id: interview.id },
      data: {
        ...(feedback !== undefined ? { feedback } : {}),
        ...(rating !== undefined ? { rating } : {}),
        ...(notes !== undefined ? { notes } : {}),
        status: status || (feedback !== undefined || rating !== undefined ? 'COMPLETED' : interview.status),
      },
    });
    res.json({ message: 'Interview updated', interview: updated });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    res.status(500).json({ message: 'Failed to update interview' });
  }
};

// ---------------------------------------------------------------------------
// Convert candidate → employee
// ---------------------------------------------------------------------------

const convertSchema = z.object({
  joiningDate: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'),
  salary: z.number().min(0).optional(),
  departmentId: z.string().optional().nullable(),
  designationId: z.string().optional().nullable(),
  locationId: z.string().optional().nullable(),
  managerId: z.string().optional().nullable(),
  employeeId: z.string().trim().max(40).optional(),
});

export const convertCandidate = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = requireCompany(req, res);
    if (!companyId) return;
    const data = convertSchema.parse(req.body);

    const candidate = await prisma.candidate.findFirst({ where: { id: req.params.id, companyId } });
    if (!candidate) return res.status(404).json({ message: 'Candidate not found' });
    if (candidate.convertedToEmployeeId) {
      return res.status(400).json({ message: 'Candidate has already been converted to an employee' });
    }

    const normalizedEmail = candidate.email.trim().toLowerCase();
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      return res.status(400).json({ message: 'A user with this email already exists' });
    }

    // Validate tenant-scoped references.
    if (data.managerId) {
      const manager = await prisma.employee.findFirst({ where: { id: data.managerId, companyId } });
      if (!manager) return res.status(400).json({ message: 'Manager not found' });
    }

    const password = generateTempPassword();
    const hashedPassword = await bcrypt.hash(password, 12);
    const empId = data.employeeId || `EMP${Date.now()}`;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          password: hashedPassword,
          role: 'EMPLOYEE',
          companyId,
          invitedBy: req.userId || undefined,
          invitedAt: new Date(),
          invited: true,
          employee: {
            create: {
              employeeId: empId,
              firstName: candidate.firstName,
              lastName: candidate.lastName,
              email: normalizedEmail,
              phone: candidate.phone,
              companyId,
              joiningDate: new Date(data.joiningDate),
              employmentStatus: 'PROBATION',
              salary: data.salary ?? undefined,
              departmentId: data.departmentId || undefined,
              designationId: data.designationId || undefined,
              locationId: data.locationId || undefined,
              managerId: data.managerId || undefined,
            },
          },
        },
        include: { employee: true },
      });

      await tx.candidate.update({
        where: { id: candidate.id },
        data: { status: 'HIRED', currentStage: 'HIRED', convertedToEmployeeId: user.employee!.id },
      });

      await tx.candidateStageHistory.create({
        data: {
          candidateId: candidate.id,
          fromStage: candidate.currentStage,
          toStage: 'HIRED',
          changedBy: req.userId || null,
        },
      });

      if (candidate.jobRequisitionId) {
        const job = await tx.jobRequisition.findFirst({ where: { id: candidate.jobRequisitionId, companyId } });
        if (job) {
          const filled = job.filled + 1;
          await tx.jobRequisition.update({
            where: { id: job.id },
            data: { filled, status: filled >= job.openings ? 'FILLED' : job.status },
          });
        }
      }

      return user;
    });

    sendEmployeeWelcomeEmail(
      normalizedEmail,
      `${candidate.firstName} ${candidate.lastName}`,
      password,
      empId,
    ).catch((err) => console.error('Failed to send welcome email:', err));

    res.status(201).json({
      message: 'Candidate hired. A welcome email with a temporary password has been sent.',
      employee: result.employee,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0]?.message || 'Invalid input' });
    if (error?.code === 'P2002') return res.status(400).json({ message: 'An employee with this employee ID already exists' });
    res.status(500).json({ message: 'Failed to convert candidate' });
  }
};
