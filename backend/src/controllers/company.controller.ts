import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { issueTokensForLogin } from '../services/token.service';
import { setAuthCookies } from '../utils/cookies';
import { z } from 'zod';
import prisma from '../lib/prisma';

const companyRegisterSchema = z.object({
  company: z.object({
    name: z.string().min(1, 'Company name is required'),
    legalName: z.string().optional(),
    domain: z.string().optional(),
    email: z.string().email('Invalid company email address'),
    phone: z.string().optional(),
    website: z.string().optional().refine(
      (val) => !val || val === '' || /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(val),
      { message: 'Invalid website URL' }
    ),
    address: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    country: z.string().optional(),
    taxId: z.string().optional(),
    registrationNumber: z.string().optional(),
    panNumber: z.string().optional(),
    gstNumber: z.string().optional(),
  }),
  admin: z.object({
    email: z.string().email('Invalid admin email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    firstName: z.string().min(1, 'First name is required'),
    lastName: z.string().min(1, 'Last name is required'),
  }),
});

/**
 * Register a new company with admin user
 */
export const registerCompany = async (req: Request, res: Response) => {
  try {
    const data = companyRegisterSchema.parse(req.body);
    const { company: companyData, admin: adminData } = data;

    // Check if company email already exists
    const existingCompany = await prisma.company.findFirst({
      where: {
        OR: [
          { email: companyData.email },
          ...(companyData.domain ? [{ domain: companyData.domain }] : []),
        ],
      },
    });

    if (existingCompany) {
      return res.status(400).json({
        message: 'Company with this email or domain already exists',
      });
    }

    // Check if admin user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: adminData.email },
    });

    if (existingUser) {
      return res.status(400).json({
        message: 'User with this email already exists',
      });
    }

    // Create company and admin user in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // Check if domain exists (within transaction)
      if (companyData.domain) {
        const existingDomain = await tx.company.findUnique({
          where: { domain: companyData.domain },
        });
        if (existingDomain) {
          throw new Error('Company with this domain already exists');
        }
      }

      // Create company within transaction
      const company = await tx.company.create({
        data: {
          name: companyData.name,
          legalName: companyData.legalName,
          domain: companyData.domain,
          email: companyData.email,
          phone: companyData.phone,
          website: companyData.website || undefined,
          address: companyData.address,
          city: companyData.city,
          state: companyData.state,
          zipCode: companyData.zipCode,
          country: companyData.country,
          taxId: companyData.taxId,
          registrationNumber: companyData.registrationNumber,
          panNumber: companyData.panNumber,
          gstNumber: companyData.gstNumber,
          onboardingDate: new Date(),
        },
      });

      const hashedPassword = await bcrypt.hash(adminData.password, 12);

      // Generate employee ID for admin
      const empId = `ADM${Date.now()}`;

      // Create admin user
      const user = await tx.user.create({
        data: {
          email: adminData.email,
          password: hashedPassword,
          // The founding user of a company is always its admin; the role is
          // never taken from the request body.
          role: 'COMPANY_ADMIN',
          companyId: company.id,
          employee: {
            create: {
              employeeId: empId,
              firstName: adminData.firstName,
              lastName: adminData.lastName,
              email: adminData.email,
              companyId: company.id,
              joiningDate: new Date(),
            },
          },
        },
        include: {
          employee: true,
        },
      });

      // Default policies MUST carry an accrualRate: the balance engine accrues
      // monthly (balance = monthsElapsed × accrualRate + carryForward − used),
      // so a policy without one yields a 0 balance and every application is
      // rejected. No .catch() here — if policy creation fails, the whole
      // registration must roll back rather than create a company whose leave
      // module silently doesn't work.
      const now = new Date();
      await tx.leavePolicy.createMany({
        data: [
          { companyId: company.id, name: 'Casual Leave', leaveType: 'CASUAL_LEAVE', maxDays: 12, accrualRate: 1.0, carryForward: false, effectiveFrom: now },
          { companyId: company.id, name: 'Sick Leave', leaveType: 'SICK_LEAVE', maxDays: 12, accrualRate: 1.0, carryForward: false, effectiveFrom: now },
          { companyId: company.id, name: 'Earned Leave', leaveType: 'EARNED_LEAVE', maxDays: 15, accrualRate: 1.25, carryForward: true, maxCarryForward: 5, effectiveFrom: now },
          { companyId: company.id, name: 'Loss of Pay', leaveType: 'LOP', maxDays: 365, carryForward: false, requiresApproval: true, effectiveFrom: now },
        ],
      });

      // 14-day trial. The subscription gate fails closed, so a company
      // without a subscription row cannot mutate anything — every new tenant
      // must start with one. STARTER must be seeded (seed-pricing.ts);
      // registration fails loudly rather than creating a bricked tenant.
      const starterPlan = await tx.plan.findUnique({ where: { type: 'STARTER' } });
      if (!starterPlan) {
        throw new Error('No STARTER plan configured — run the pricing seed before accepting registrations');
      }
      await tx.subscription.create({
        data: {
          companyId: company.id,
          planId: starterPlan.id,
          status: 'TRIAL',
          trialEndDate: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
          employeeCount: 1,
          basePrice: 0,
          subtotal: 0,
          total: 0,
        },
      });

      return { company, user };
    });

    const { accessToken, refreshToken } = await issueTokensForLogin({
      id: result.user.id,
      role: result.user.role,
      tokenVersion: (result.user as any).tokenVersion ?? 0,
      companyId: result.company.id,
    });
    setAuthCookies(res, accessToken, refreshToken);

    res.status(201).json({
      message: 'Company registered successfully',
      company: {
        id: result.company.id,
        name: result.company.name,
        email: result.company.email,
        domain: result.company.domain,
      },
      user: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
        companyId: result.user.companyId,
        employee: result.user.employee,
      },
      token: accessToken,
      accessToken,
      refreshToken,
    });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        message: 'Validation error',
        errors: error.errors,
      });
    }
    console.error('Company registration error:', error);
    res.status(500).json({
      message: error.message || 'Company registration failed',
    });
  }
};

