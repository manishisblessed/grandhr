/**
 * Seeds two tenants (A and B) plus platform/orphan users for the
 * tenant-isolation suite. Returns ids and ready-to-use Bearer tokens.
 *
 * Tokens are minted directly with the JWT util: the auth middleware loads
 * role/companyId from the DB on every request, so a token only needs a valid
 * userId + tokenVersion.
 */
import bcrypt from 'bcryptjs';
import prisma from '../../../src/lib/prisma';
import { generateAccessToken } from '../../../src/utils/jwt.util';

// Cost 4 keeps seeding fast; these passwords are never attacked in tests.
const hash = (pw: string) => bcrypt.hashSync(pw, 4);

export interface SeededTenants {
  companyA: { id: string };
  companyB: { id: string };
  hrA: { userId: string; employeeId: string; token: string };
  empA: { userId: string; employeeId: string; token: string };
  hrB: { userId: string; employeeId: string; token: string };
  empB: { userId: string; employeeId: string; token: string };
  superAdmin: { userId: string; token: string };
  orphan: { userId: string; token: string };
  /** Token whose JWT claims say SUPER_ADMIN but whose DB role is EMPLOYEE. */
  forgedEmpA: { token: string };
  leaveB: { id: string };
  templateB: { id: string };
  templateGlobal: { id: string };
}

export async function createMember(opts: {
  email: string;
  role: 'COMPANY_ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE';
  companyId: string | null;
  firstName: string;
}): Promise<{ userId: string; employeeId: string; token: string }> {
  const user = await prisma.user.create({
    data: {
      email: opts.email,
      password: hash('Test-Password-1234'),
      role: opts.role,
      companyId: opts.companyId,
      employee: {
        create: {
          employeeId: `E-${opts.firstName}`,
          firstName: opts.firstName,
          lastName: 'Test',
          email: opts.email,
          companyId: opts.companyId,
          salary: 50000,
        },
      },
    },
    include: { employee: true },
  });
  return {
    userId: user.id,
    employeeId: user.employee!.id,
    token: generateAccessToken(user.id, user.role, user.tokenVersion, opts.companyId || undefined),
  };
}

export async function seedTenants(): Promise<SeededTenants> {
  await resetDb();

  const companyA = await prisma.company.create({
    data: { name: 'Alpha Pvt Ltd', email: 'alpha@test.local' },
  });
  const companyB = await prisma.company.create({
    data: { name: 'Beta Pvt Ltd', email: 'beta@test.local' },
  });

  // The subscription gate fails CLOSED (no subscription → 402 on mutations),
  // so every seeded tenant needs a valid trial like real tenants have.
  const plan = await prisma.plan.upsert({
    where: { type: 'STARTER' },
    update: {},
    create: { type: 'STARTER', name: 'Starter', pricePerEmployee: 49, features: [] },
  });
  const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  for (const companyId of [companyA.id, companyB.id]) {
    await prisma.subscription.create({
      data: {
        companyId,
        planId: plan.id,
        status: 'TRIAL',
        trialEndDate: trialEnd,
        employeeCount: 0,
        basePrice: 0,
        subtotal: 0,
        total: 0,
      },
    });
  }

  const hrA = await createMember({ email: 'hr.a@test.local', role: 'HR', companyId: companyA.id, firstName: 'HrA' });
  const empA = await createMember({ email: 'emp.a@test.local', role: 'EMPLOYEE', companyId: companyA.id, firstName: 'EmpA' });
  const hrB = await createMember({ email: 'hr.b@test.local', role: 'HR', companyId: companyB.id, firstName: 'HrB' });
  const empB = await createMember({ email: 'emp.b@test.local', role: 'EMPLOYEE', companyId: companyB.id, firstName: 'EmpB' });

  const superAdminUser = await prisma.user.create({
    data: { email: 'root@test.local', password: hash('Test-Password-1234'), role: 'SUPER_ADMIN' },
  });

  const orphanUser = await prisma.user.create({
    data: {
      email: 'orphan@test.local',
      password: hash('Test-Password-1234'),
      role: 'EMPLOYEE',
      employee: { create: { employeeId: 'E-Orphan', firstName: 'Orphan', lastName: 'Test' } },
    },
  });

  const leaveB = await prisma.leave.create({
    data: {
      employeeId: empB.employeeId,
      type: 'CASUAL_LEAVE',
      startDate: new Date('2026-01-05'),
      endDate: new Date('2026-01-06'),
      days: 2,
      reason: 'Private to company B',
    },
  });

  const templateB = await prisma.documentTemplate.create({
    data: {
      companyId: companyB.id,
      name: 'B confidential letter',
      type: 'CUSTOM',
      source: 'CUSTOM',
      htmlBody: '<p>Dear {{employee.fullName}}, your salary is {{employee.salary}}.</p>',
    },
  });

  const templateGlobal = await prisma.documentTemplate.create({
    data: {
      companyId: null,
      name: 'Global offer letter',
      type: 'OFFER_LETTER',
      source: 'BUILT_IN',
      htmlBody: '<p>Dear {{employee.fullName}}, salary {{employee.salary}}.</p>',
    },
  });

  return {
    companyA: { id: companyA.id },
    companyB: { id: companyB.id },
    hrA,
    empA,
    hrB,
    empB,
    superAdmin: {
      userId: superAdminUser.id,
      token: generateAccessToken(superAdminUser.id, 'SUPER_ADMIN', superAdminUser.tokenVersion),
    },
    orphan: {
      userId: orphanUser.id,
      token: generateAccessToken(orphanUser.id, 'EMPLOYEE', orphanUser.tokenVersion),
    },
    forgedEmpA: {
      // Claims lie (SUPER_ADMIN, no company); the DB row is EMPLOYEE in company A.
      token: generateAccessToken(empA.userId, 'SUPER_ADMIN', 0),
    },
    leaveB: { id: leaveB.id },
    templateB: { id: templateB.id },
    templateGlobal: { id: templateGlobal.id },
  };
}

/** Deletes seeded rows in dependency order. Safe on an empty database. */
export async function resetDb(): Promise<void> {
  await prisma.notification.deleteMany();
  await prisma.ticketReply.deleteMany();
  await prisma.supportTicket.deleteMany();
  await prisma.payroll.deleteMany();
  await prisma.performanceReview.deleteMany();
  await prisma.leave.deleteMany();
  await prisma.documentTemplate.deleteMany();
  await prisma.generatedDocument.deleteMany();
  await prisma.document.deleteMany();
  await prisma.automationJob.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.paymentOrder.deleteMany();
  await prisma.subscription.deleteMany();
  // P4 tables
  await prisma.interview.deleteMany();
  await prisma.candidateStageHistory.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.jobRequisition.deleteMany();
  await prisma.employeeLifecycleEvent.deleteMany();
  await prisma.attendance.deleteMany();
  await prisma.attendanceRegularization.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.leavePolicy.deleteMany();
  await prisma.configuration.deleteMany();
  await prisma.department.deleteMany();
  await prisma.designation.deleteMany();
  await prisma.location.deleteMany();
  await prisma.employee.deleteMany();
  await prisma.user.deleteMany();
  await prisma.company.deleteMany();
}
