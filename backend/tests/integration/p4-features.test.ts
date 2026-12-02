/**
 * P4 feature integration tests: org-structure CRUD, recruitment/ATS,
 * lifecycle offboarding and statutory settings — with the same tenant-
 * isolation guarantees as the rest of the API. Runs only with
 * RUN_INTEGRATION=1 against a real Postgres (see tenant-isolation.test.ts).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index';
import prisma from '../../src/lib/prisma';
import { seedTenants, resetDb, createMember, type SeededTenants } from './helpers/seed';

const runIntegration = process.env.RUN_INTEGRATION === '1';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe.runIf(runIntegration)('P4 features', () => {
  let s: SeededTenants;
  let adminA: { userId: string; employeeId: string; token: string };

  beforeAll(async () => {
    s = await seedTenants();
    adminA = await createMember({
      email: 'admin.a@test.local',
      role: 'COMPANY_ADMIN',
      companyId: s.companyA.id,
      firstName: 'AdminA',
    });
  });

  afterAll(async () => {
    await resetDb();
    await prisma.$disconnect();
  });

  // ---- org structure -------------------------------------------------------

  it('org: HR creates a department; the other tenant cannot see or edit it', async () => {
    const created = await request(app)
      .post('/api/org/departments')
      .set(auth(s.hrA.token))
      .send({ name: 'Engineering', code: 'ENG' });
    expect(created.status).toBe(201);
    const deptId = created.body.department.id;

    const listA = await request(app).get('/api/org/departments').set(auth(s.hrA.token));
    expect(listA.status).toBe(200);
    expect(listA.body.departments.map((d: any) => d.id)).toContain(deptId);

    const listB = await request(app).get('/api/org/departments').set(auth(s.hrB.token));
    expect(listB.status).toBe(200);
    expect(listB.body.departments.map((d: any) => d.id)).not.toContain(deptId);

    const updateB = await request(app)
      .put(`/api/org/departments/${deptId}`)
      .set(auth(s.hrB.token))
      .send({ name: 'Hijacked' });
    expect(updateB.status).toBe(404);

    const deleteB = await request(app).delete(`/api/org/departments/${deptId}`).set(auth(s.hrB.token));
    expect(deleteB.status).toBe(404);
  });

  it('org: employees can read but not write', async () => {
    const read = await request(app).get('/api/org/designations').set(auth(s.empA.token));
    expect(read.status).toBe(200);
    const write = await request(app)
      .post('/api/org/designations')
      .set(auth(s.empA.token))
      .send({ name: 'Self-promotion' });
    expect(write.status).toBe(403);
  });

  it('org: shift working hours are computed (overnight supported)', async () => {
    const res = await request(app)
      .post('/api/org/shifts')
      .set(auth(s.hrA.token))
      .send({ name: 'Night', startTime: '22:00', endTime: '06:00', breakDuration: 60 });
    expect(res.status).toBe(201);
    expect(res.body.shift.workingHours).toBe(7);
  });

  it('org chart: only own-company employees, no salary data', async () => {
    const res = await request(app).get('/api/org/chart').set(auth(s.empA.token));
    expect(res.status).toBe(200);
    const names = res.body.employees.map((e: any) => e.name);
    expect(names.join(' ')).not.toContain('HrB');
    expect(JSON.stringify(res.body)).not.toContain('salary');
  });

  // ---- recruitment ---------------------------------------------------------

  let candidateId: string;

  it('recruitment: pipeline is tenant-scoped and role-guarded', async () => {
    const reqRes = await request(app)
      .post('/api/recruitment/requisitions')
      .set(auth(s.hrA.token))
      .send({ title: 'Backend Engineer', jobType: 'FULL_TIME', openings: 1 });
    expect(reqRes.status).toBe(201);

    const candRes = await request(app)
      .post('/api/recruitment/candidates')
      .set(auth(s.hrA.token))
      .send({
        firstName: 'Asha',
        lastName: 'Verma',
        email: 'asha.verma@test.local',
        jobRequisitionId: reqRes.body.requisition.id,
        expectedSalary: 900000,
      });
    expect(candRes.status).toBe(201);
    candidateId = candRes.body.candidate.id;

    // Employee role: no access to the pipeline.
    const empRead = await request(app).get('/api/recruitment/candidates').set(auth(s.empA.token));
    expect(empRead.status).toBe(403);

    // Other tenant: list empty, direct access 404.
    const listB = await request(app).get('/api/recruitment/candidates').set(auth(s.hrB.token));
    expect(listB.status).toBe(200);
    expect(listB.body.candidates.map((c: any) => c.id)).not.toContain(candidateId);
    const getB = await request(app).get(`/api/recruitment/candidates/${candidateId}`).set(auth(s.hrB.token));
    expect(getB.status).toBe(404);
    const moveB = await request(app)
      .post(`/api/recruitment/candidates/${candidateId}/stage`)
      .set(auth(s.hrB.token))
      .send({ stage: 'OFFER' });
    expect(moveB.status).toBe(404);
  });

  it('recruitment: stage moves are recorded in history', async () => {
    const move = await request(app)
      .post(`/api/recruitment/candidates/${candidateId}/stage`)
      .set(auth(s.hrA.token))
      .send({ stage: 'INTERVIEW', notes: 'Strong resume' });
    expect(move.status).toBe(200);
    const detail = await request(app).get(`/api/recruitment/candidates/${candidateId}`).set(auth(s.hrA.token));
    expect(detail.body.candidate.currentStage).toBe('INTERVIEW');
    expect(detail.body.candidate.stageHistory.length).toBeGreaterThanOrEqual(2);
  });

  it('recruitment: convert creates a working employee account exactly once', async () => {
    const convert = await request(app)
      .post(`/api/recruitment/candidates/${candidateId}/convert`)
      .set(auth(s.hrA.token))
      .send({ joiningDate: '2026-12-15', salary: 75000 });
    expect(convert.status).toBe(201);
    expect(convert.body.employee.companyId).toBe(s.companyA.id);

    const user = await prisma.user.findUnique({ where: { email: 'asha.verma@test.local' } });
    expect(user?.companyId).toBe(s.companyA.id);
    expect(user?.role).toBe('EMPLOYEE');

    const requisitions = await request(app).get('/api/recruitment/requisitions').set(auth(s.hrA.token));
    expect(requisitions.body.requisitions[0].filled).toBe(1);
    expect(requisitions.body.requisitions[0].status).toBe('FILLED');

    const again = await request(app)
      .post(`/api/recruitment/candidates/${candidateId}/convert`)
      .set(auth(s.hrA.token))
      .send({ joiningDate: '2026-12-15' });
    expect(again.status).toBe(400);
  });

  // ---- lifecycle -----------------------------------------------------------

  it('lifecycle: termination deactivates the login and kills existing tokens', async () => {
    const victim = await createMember({
      email: 'leaver@test.local',
      role: 'EMPLOYEE',
      companyId: s.companyA.id,
      firstName: 'Leaver',
    });

    // Token works before the exit.
    const before = await request(app).get('/api/payroll/my-payrolls').set(auth(victim.token));
    expect(before.status).toBe(200);

    const term = await request(app)
      .post(`/api/lifecycle/${victim.employeeId}/terminate`)
      .set(auth(s.hrA.token))
      .send({ lastWorkingDate: '2026-12-31', reason: 'Position eliminated' });
    expect(term.status).toBe(200);

    const after = await request(app).get('/api/payroll/my-payrolls').set(auth(victim.token));
    expect([401, 403]).toContain(after.status);

    const history = await request(app).get(`/api/lifecycle/${victim.employeeId}/history`).set(auth(s.hrA.token));
    expect(history.status).toBe(200);
    expect(history.body.events[0].eventType).toBe('TERMINATION');
  });

  it('lifecycle: cross-tenant actions 404; employees cannot call it at all', async () => {
    const crossTenant = await request(app)
      .post(`/api/lifecycle/${s.empB.employeeId}/confirm`)
      .set(auth(s.hrA.token))
      .send({});
    expect(crossTenant.status).toBe(404);

    const asEmployee = await request(app)
      .post(`/api/lifecycle/${s.empA.employeeId}/confirm`)
      .set(auth(s.empA.token))
      .send({});
    expect(asEmployee.status).toBe(403);
  });

  it('lifecycle: the only company admin cannot be offboarded', async () => {
    const res = await request(app)
      .post(`/api/lifecycle/${adminA.employeeId}/terminate`)
      .set(auth(s.hrA.token))
      .send({ lastWorkingDate: '2026-12-31', reason: 'oops' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/only company admin/i);
  });

  // ---- statutory settings --------------------------------------------------

  it('statutory: settings are per-company and admin-gated', async () => {
    // HR can read but not write.
    const readHr = await request(app).get('/api/payroll/statutory').set(auth(s.hrA.token));
    expect(readHr.status).toBe(200);
    expect(readHr.body.config.pf.enabled).toBe(true);

    const writeHr = await request(app)
      .put('/api/payroll/statutory')
      .set(auth(s.hrA.token))
      .send({ pt: { enabled: false } });
    expect(writeHr.status).toBe(403);

    // Admin configures company A: no professional tax.
    const writeAdmin = await request(app)
      .put('/api/payroll/statutory')
      .set(auth(adminA.token))
      .send({ pt: { enabled: false }, tds: { regime: 'NEW', standardDeduction: 75000, rebateLimit: 1200000, cessRate: 0.04 } });
    expect(writeAdmin.status).toBe(200);
    expect(writeAdmin.body.config.pt.enabled).toBe(false);
    expect(writeAdmin.body.config.tds.regime).toBe('NEW');

    // Company A sees the change; company B still has defaults.
    const readA = await request(app).get('/api/payroll/statutory').set(auth(s.hrA.token));
    expect(readA.body.config.pt.enabled).toBe(false);
    const readB = await request(app).get('/api/payroll/statutory').set(auth(s.hrB.token));
    expect(readB.body.config.pt.enabled).toBe(true);
  });

  // ---- attendance regularization -------------------------------------------

  it('regularization: employee requests, other tenant cannot approve, HR approval materialises attendance', async () => {
    const reqRes = await request(app)
      .post('/api/attendance/regularization')
      .set(auth(s.empA.token))
      .send({
        date: '2026-11-20',
        clockIn: '2026-11-20T03:30:00.000Z',
        clockOut: '2026-11-20T12:30:00.000Z',
        reason: 'Forgot to punch in at the client site',
      });
    expect(reqRes.status).toBe(201);
    const regId = reqRes.body.regularization.id;

    const approveB = await request(app)
      .put(`/api/attendance/regularization/${regId}`)
      .set(auth(s.hrB.token))
      .send({ action: 'APPROVE' });
    expect(approveB.status).toBe(404);

    const approveA = await request(app)
      .put(`/api/attendance/regularization/${regId}`)
      .set(auth(s.hrA.token))
      .send({ action: 'APPROVE' });
    expect(approveA.status).toBe(200);

    const attendance = await prisma.attendance.findFirst({
      where: { employeeId: s.empA.employeeId, regularizationId: regId },
    });
    expect(attendance).toBeTruthy();
    expect(attendance!.status).toBe('PRESENT');
    expect(attendance!.totalHours).toBe(9);
  });

  // ---- payroll lock --------------------------------------------------------

  it('payroll lock: HR locks, edits refuse, only admins unlock', async () => {
    const payroll = await prisma.payroll.create({
      data: {
        employeeId: s.empA.employeeId,
        month: 11,
        year: 2026,
        baseSalary: 50000,
        netSalary: 45000,
        status: 'PENDING',
      },
    });

    const lock = await request(app).post(`/api/payroll/${payroll.id}/lock`).set(auth(s.hrA.token));
    expect(lock.status).toBe(200);

    const lockB = await request(app).post(`/api/payroll/${payroll.id}/lock`).set(auth(s.hrB.token));
    expect(lockB.status).toBe(404);

    const edit = await request(app)
      .put(`/api/payroll/${payroll.id}`)
      .set(auth(s.hrA.token))
      .send({ status: 'PAID' });
    expect(edit.status).toBe(400);

    const unlockHr = await request(app).post(`/api/payroll/${payroll.id}/unlock`).set(auth(s.hrA.token));
    expect(unlockHr.status).toBe(403);

    const unlockAdmin = await request(app).post(`/api/payroll/${payroll.id}/unlock`).set(auth(adminA.token));
    expect(unlockAdmin.status).toBe(200);
  });

  it('payslip PDF: own payslip downloads; cross-tenant HR gets 404', async () => {
    const payroll = await prisma.payroll.findFirst({ where: { employeeId: s.empA.employeeId } });
    const own = await request(app).get(`/api/payroll/${payroll!.id}/payslip.pdf`).set(auth(s.empA.token));
    expect(own.status).toBe(200);
    expect(own.headers['content-type']).toContain('application/pdf');

    const otherEmp = await request(app).get(`/api/payroll/${payroll!.id}/payslip.pdf`).set(auth(s.empB.token));
    expect(otherEmp.status).toBe(404);
    const hrB = await request(app).get(`/api/payroll/${payroll!.id}/payslip.pdf`).set(auth(s.hrB.token));
    expect(hrB.status).toBe(404);
  });
});
