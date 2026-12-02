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

    const queueA = await request(app).get('/api/attendance/regularization').set(auth(s.hrA.token));
    expect(queueA.status).toBe(200);
    const queued = queueA.body.requests.find((r: any) => r.id === regId);
    expect(queued).toBeTruthy();
    expect(queued.employee?.id).toBe(s.empA.employeeId);

    const queueB = await request(app).get('/api/attendance/regularization').set(auth(s.hrB.token));
    expect(queueB.status).toBe(200);
    expect(queueB.body.requests.some((r: any) => r.id === regId)).toBe(false);

    const mine = await request(app).get('/api/attendance/regularization/mine').set(auth(s.empA.token));
    expect(mine.status).toBe(200);
    expect(mine.body.requests.some((r: any) => r.id === regId)).toBe(true);

    // HR in the same company is told about the request; the other tenant is not.
    expect(await prisma.notification.count({ where: { userId: s.hrA.userId, type: 'ATTENDANCE' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: s.hrB.userId, type: 'ATTENDANCE' } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: s.empA.userId, type: 'ATTENDANCE' } })).toBe(0);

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

    const decision = await prisma.notification.findFirst({
      where: { userId: s.empA.userId, type: 'ATTENDANCE' },
    });
    expect(decision?.title).toBe('Punch fix approved');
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

  // ---- dashboards ----------------------------------------------------------

  it('dashboards: counts use company-local days and the payroll KPI is money, not a row count', async () => {
    // The punch is keyed at IST midnight, which on this UTC test host is the
    // previous UTC day. It must still land in "today" and in today's trend bar.
    const punch = await request(app).post('/api/attendance/clock-in').set(auth(s.empA.token));
    expect(punch.status).toBe(200);

    const istToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date()); // YYYY-MM-DD
    const [year, month] = istToday.split('-').map(Number);
    await prisma.payroll.upsert({
      where: { employeeId_month_year: { employeeId: s.empA.employeeId, month, year } },
      update: { netSalary: 41234.5 },
      create: { employeeId: s.empA.employeeId, month, year, baseSalary: 50000, netSalary: 41234.5, status: 'PENDING' },
    });
    const monthRows = { month, year, employee: { companyId: s.companyA.id } };
    const expectedCount = await prisma.payroll.count({ where: monthRows });
    const expectedSum = await prisma.payroll.aggregate({ where: monthRows, _sum: { netSalary: true } });

    const dash = await request(app).get('/api/dashboard/admin').set(auth(s.hrA.token));
    expect(dash.status).toBe(200);
    const trend = dash.body.attendanceTrend;
    expect(trend).toHaveLength(7);
    expect(trend[6].date).toBe(istToday);
    expect(dash.body.stats.todayAttendance).toBeGreaterThanOrEqual(1);
    expect(trend[6].present).toBe(dash.body.stats.todayAttendance);
    expect(dash.body.stats.monthlyPayrolls).toBe(expectedCount);
    expect(dash.body.stats.monthlyPayrollTotal).toBe(Number(expectedSum._sum.netSalary));
    expect(dash.body.stats.monthlyPayrollTotal).not.toBe(expectedCount);

    const dashB = await request(app).get('/api/dashboard/admin').set(auth(s.hrB.token));
    expect(dashB.status).toBe(200);
    expect(dashB.body.stats.monthlyPayrollTotal).toBe(0);
    expect(dashB.body.attendanceTrend[6].present).toBe(0);

    // The employee view finds today's punch (it used to match the exact current instant).
    const mine = await request(app).get('/api/dashboard/employee').set(auth(s.empA.token));
    expect(mine.status).toBe(200);
    expect(mine.body.todayAttendance?.id).toBe(punch.body.attendance.id);
    expect(mine.body.stats.totalWorkDays).toBeGreaterThanOrEqual(1);
    expect(mine.body.stats.recordedDays).toBeGreaterThanOrEqual(mine.body.stats.totalWorkDays);
  });

  // ---- attendance date ranges ----------------------------------------------

  it('attendance ranges: a date-only month means whole IST days, the 1st and the last included', async () => {
    // Rows are keyed at IST midnight: 18:30 UTC the day before.
    const keys = {
      feb28: '2025-02-27T18:30:00.000Z',
      mar01: '2025-02-28T18:30:00.000Z',
      mar31: '2025-03-30T18:30:00.000Z',
      apr01: '2025-03-31T18:30:00.000Z',
    };
    for (const date of Object.values(keys)) {
      await prisma.attendance.create({
        data: { employeeId: s.empA.employeeId, date: new Date(date), status: 'PRESENT' },
      });
    }
    const march = { startDate: '2025-03-01', endDate: '2025-03-31', limit: 40 };

    const mine = await request(app).get('/api/attendance/my-attendance').query(march).set(auth(s.empA.token));
    expect(mine.status).toBe(200);
    expect(mine.body.attendances.map((a: any) => a.date).sort()).toEqual([keys.mar01, keys.mar31]);

    const byHr = await request(app)
      .get(`/api/attendance/employee/${s.empA.employeeId}`)
      .query(march)
      .set(auth(s.hrA.token));
    expect(byHr.status).toBe(200);
    expect(byHr.body.attendances.map((a: any) => a.date).sort()).toEqual([keys.mar01, keys.mar31]);

    const bad = await request(app)
      .get('/api/attendance/my-attendance')
      .query({ startDate: 'soon', endDate: '2025-03-31' })
      .set(auth(s.empA.token));
    expect(bad.status).toBe(400);
  });

  // ---- approving your own requests -----------------------------------------

  it('approvals: HR cannot sign off their own leave or punch fix; a company admin can', async () => {
    const hrLeave = await prisma.leave.create({
      data: {
        employeeId: s.hrA.employeeId,
        type: 'LOP',
        startDate: new Date('2026-12-21'),
        endDate: new Date('2026-12-21'),
        days: 1,
        reason: 'Family function',
      },
    });
    const selfApprove = await request(app)
      .put(`/api/leaves/${hrLeave.id}/status`)
      .set(auth(s.hrA.token))
      .send({ status: 'APPROVED' });
    expect(selfApprove.status).toBe(403);
    const selfReject = await request(app)
      .put(`/api/leaves/${hrLeave.id}/status`)
      .set(auth(s.hrA.token))
      .send({ status: 'REJECTED', rejectedReason: 'Changed my mind' });
    expect(selfReject.status).toBe(403);
    const byAdmin = await request(app)
      .put(`/api/leaves/${hrLeave.id}/status`)
      .set(auth(adminA.token))
      .send({ status: 'APPROVED' });
    expect(byAdmin.status).toBe(200);

    // Nobody sits above the company admin, so they may decide their own.
    const adminLeave = await prisma.leave.create({
      data: {
        employeeId: adminA.employeeId,
        type: 'LOP',
        startDate: new Date('2026-12-22'),
        endDate: new Date('2026-12-22'),
        days: 1,
        reason: 'Travel',
      },
    });
    const adminSelf = await request(app)
      .put(`/api/leaves/${adminLeave.id}/status`)
      .set(auth(adminA.token))
      .send({ status: 'APPROVED' });
    expect(adminSelf.status).toBe(200);

    const fix = await request(app)
      .post('/api/attendance/regularization')
      .set(auth(s.hrA.token))
      .send({ date: '2026-11-19', clockIn: '2026-11-19T03:30:00.000Z', reason: 'Badge reader was down' });
    expect(fix.status).toBe(201);
    const fixId = fix.body.regularization.id;
    const fixSelf = await request(app)
      .put(`/api/attendance/regularization/${fixId}`)
      .set(auth(s.hrA.token))
      .send({ action: 'APPROVE' });
    expect(fixSelf.status).toBe(403);
    const fixByAdmin = await request(app)
      .put(`/api/attendance/regularization/${fixId}`)
      .set(auth(adminA.token))
      .send({ action: 'APPROVE' });
    expect(fixByAdmin.status).toBe(200);
  });

  // ---- payroll edits ---------------------------------------------------------

  it('payroll edits: marking a generated payroll paid keeps net pay; amount edits stay consistent', async () => {
    // A row as "Generate payroll" stores it: gross in baseSalary, the total in deductions.
    const row = await prisma.payroll.create({
      data: {
        employeeId: s.empA.employeeId,
        month: 9,
        year: 2026,
        baseSalary: 52000,
        allowances: 10000,
        deductions: 4500,
        pf: 1800,
        pt: 200,
        tds: 2000,
        tax: 2000,
        netSalary: 47500,
        status: 'PENDING',
      },
    });

    // The web editor resends every figure along with the new status (and
    // null for empty notes, which the API used to reject with a 400).
    const paid = await request(app).put(`/api/payroll/${row.id}`).set(auth(s.hrA.token)).send({
      baseSalary: 52000,
      allowances: 10000,
      deductions: 4500,
      tax: 2000,
      status: 'PAID',
      notes: null,
    });
    expect(paid.status).toBe(200);
    expect(paid.body.payroll.netSalary).toBe(47500);
    expect(paid.body.payroll.status).toBe('PAID');
    expect(paid.body.payroll.paidDate).toBeTruthy();

    // The payslip notification quotes the real net pay (it is sent in the background).
    let note = null as Awaited<ReturnType<typeof prisma.notification.findFirst>>;
    for (let i = 0; i < 80 && !note; i++) {
      note = await prisma.notification.findFirst({
        where: { userId: s.empA.userId, title: { startsWith: 'Payslip ready' } },
      });
      if (!note) await new Promise((r) => setTimeout(r, 25));
    }
    expect(note?.message).toContain('47,500');

    const pf = await request(app).put(`/api/payroll/${row.id}`).set(auth(s.hrA.token)).send({ pf: 2000 });
    expect(pf.status).toBe(200);
    expect(pf.body.payroll.deductions).toBe(4700);
    expect(pf.body.payroll.netSalary).toBe(47300);

    // Reading it back: the employee and HR can; a manager has no payroll rights.
    const managerA = await createMember({
      email: 'manager.a@test.local',
      role: 'MANAGER',
      companyId: s.companyA.id,
      firstName: 'ManagerA',
    });
    expect((await request(app).get(`/api/payroll/${row.id}`).set(auth(s.empA.token))).status).toBe(200);
    expect((await request(app).get(`/api/payroll/${row.id}`).set(auth(s.hrA.token))).status).toBe(200);
    expect((await request(app).get(`/api/payroll/${row.id}`).set(auth(managerA.token))).status).toBe(403);
  });

  // ---- a manager's team ----------------------------------------------------

  it('team scope: a manager sees and decides only their direct reports; employees see only their own leave', async () => {
    const lead = await createMember({ email: 'lead.a@test.local', role: 'MANAGER', companyId: s.companyA.id, firstName: 'LeadA' });
    const report = await createMember({ email: 'report.a@test.local', role: 'EMPLOYEE', companyId: s.companyA.id, firstName: 'ReportA' });
    await prisma.employee.update({ where: { id: report.employeeId }, data: { managerId: lead.employeeId } });

    const leaveFor = (employeeId: string, day: string) =>
      prisma.leave.create({
        data: { employeeId, type: 'LOP', startDate: new Date(day), endDate: new Date(day), days: 1, reason: 'Personal' },
      });
    const teamLeave = await leaveFor(report.employeeId, '2026-12-28');
    const otherLeave = await leaveFor(s.empA.employeeId, '2026-12-29');
    const idsOf = (res: request.Response) => res.body.leaves.map((l: any) => l.id);

    const byLead = await request(app).get('/api/leaves').query({ limit: 100 }).set(auth(lead.token));
    expect(byLead.status).toBe(200);
    expect(idsOf(byLead)).toEqual([teamLeave.id]);
    const byHr = await request(app).get('/api/leaves').query({ limit: 100 }).set(auth(s.hrA.token));
    expect(idsOf(byHr)).toEqual(expect.arrayContaining([teamLeave.id, otherLeave.id]));
    // This list used to hand any employee the whole company's leave, reasons included.
    const byEmployee = await request(app).get('/api/leaves').query({ limit: 100 }).set(auth(s.empA.token));
    expect(byEmployee.status).toBe(200);
    expect(idsOf(byEmployee)).toContain(otherLeave.id);
    expect(byEmployee.body.leaves.every((l: any) => l.employeeId === s.empA.employeeId)).toBe(true);

    const get = (id: string, token: string) => request(app).get(`/api/leaves/${id}`).set(auth(token));
    expect((await get(teamLeave.id, lead.token)).status).toBe(200);
    expect((await get(otherLeave.id, lead.token)).status).toBe(404);
    expect((await get(otherLeave.id, s.empA.token)).status).toBe(200);
    expect((await get(teamLeave.id, s.empA.token)).status).toBe(404);

    const decide = (id: string) =>
      request(app).put(`/api/leaves/${id}/status`).set(auth(lead.token)).send({ status: 'APPROVED' });
    expect((await decide(otherLeave.id)).status).toBe(403);
    expect((await decide(teamLeave.id)).status).toBe(200);

    // Punch fixes follow the same rule (deciding used to be open to any manager).
    const fixFor = (token: string, day: string) =>
      request(app)
        .post('/api/attendance/regularization')
        .set(auth(token))
        .send({ date: day, clockIn: `${day}T03:30:00.000Z`, reason: 'Forgot to punch in' });
    const teamFix = await fixFor(report.token, '2026-11-18');
    const otherFix = await fixFor(s.empA.token, '2026-11-17');
    expect([teamFix.status, otherFix.status]).toEqual([201, 201]);
    const queue = await request(app).get('/api/attendance/regularization').query({ status: 'ALL' }).set(auth(lead.token));
    expect(queue.status).toBe(200);
    expect(queue.body.requests.map((r: any) => r.id)).toEqual([teamFix.body.regularization.id]);
    const decideFix = (id: string) =>
      request(app).put(`/api/attendance/regularization/${id}`).set(auth(lead.token)).send({ action: 'APPROVE' });
    expect((await decideFix(otherFix.body.regularization.id)).status).toBe(403);
    expect((await decideFix(teamFix.body.regularization.id)).status).toBe(200);

    // The manager's dashboard counts their team's pending leave and shows no company payroll.
    await leaveFor(report.employeeId, '2026-12-30');
    const dash = await request(app).get('/api/dashboard/admin').set(auth(lead.token));
    expect(dash.status).toBe(200);
    expect(dash.body.stats.pendingLeaves).toBe(1);
    expect(dash.body.stats.teamSize).toBe(1);
    expect(dash.body.stats.monthlyPayrolls).toBeNull();
    expect(dash.body.stats.monthlyPayrollTotal).toBeNull();
    const hrDash = await request(app).get('/api/dashboard/admin').set(auth(s.hrA.token));
    expect(hrDash.body.stats.pendingLeaves).toBeGreaterThanOrEqual(2);
    expect(hrDash.body.stats.teamSize).toBeUndefined();
    expect(typeof hrDash.body.stats.monthlyPayrollTotal).toBe('number');
  });

  // ---- support ---------------------------------------------------------------

  it('support: each notification links to the ticket, on a page the recipient can open', async () => {
    const created = await request(app)
      .post('/api/support')
      .set(auth(s.empA.token))
      .send({ title: 'Payslip PDF is blank', description: 'It downloads but shows nothing', category: 'TECHNICAL' });
    expect(created.status).toBe(201);
    const ticketId = created.body.ticket.id;

    const toHr = await prisma.notification.findFirst({ where: { userId: s.hrA.userId, title: 'New Support Ticket' } });
    expect(toHr?.link).toBe(`/hr/support/${ticketId}`);
    expect(await prisma.notification.count({ where: { userId: s.hrB.userId, title: 'New Support Ticket' } })).toBe(0);

    const reply = await request(app)
      .post(`/api/support/${ticketId}/reply`)
      .set(auth(s.hrA.token))
      .send({ message: 'Looking into it' });
    expect(reply.status).toBe(201);
    const replied = await prisma.notification.findFirst({ where: { userId: s.empA.userId, title: 'Ticket Reply' } });
    // Employees have no /hr pages on the web.
    expect(replied?.link).toBe(`/employee/support/${ticketId}`);

    const resolved = await request(app)
      .patch(`/api/support/${ticketId}/status`)
      .set(auth(s.hrA.token))
      .send({ status: 'RESOLVED', resolution: 'Fixed in the latest app' });
    expect(resolved.status).toBe(200);
    const done = await prisma.notification.findFirst({ where: { userId: s.empA.userId, title: 'Ticket Resolved' } });
    expect(done?.link).toBe(`/employee/support/${ticketId}`);

    expect((await request(app).get(`/api/support/${ticketId}`).set(auth(s.empA.token))).status).toBe(200);
    expect((await request(app).get(`/api/support/${ticketId}`).set(auth(s.hrB.token))).status).toBe(404);
  });

  it("support: the creator's replies reach the staff handling the ticket", async () => {
    const created = await request(app)
      .post('/api/support')
      .set(auth(s.empA.token))
      .send({ title: 'Cannot punch in', description: 'The button spins forever', category: 'TECHNICAL' });
    expect(created.status).toBe(201);
    const ticketId = created.body.ticket.id;
    const link = `/hr/support/${ticketId}`;
    const replies = (userId: string) => prisma.notification.findMany({ where: { userId, title: 'Ticket Reply', link } });
    const say = (token: string, message: string) =>
      request(app).post(`/api/support/${ticketId}/reply`).set(auth(token)).send({ message });

    // No one has picked it up yet: every admin and HR in the company hears about it.
    expect((await say(s.empA.token, 'Still happening on Android')).status).toBe(201);
    expect(await replies(s.hrA.userId)).toHaveLength(1);
    expect(await replies(adminA.userId)).toHaveLength(1);
    expect((await replies(s.hrA.userId))[0].message).toBe('EmpA Test replied on "Cannot punch in".');
    expect(await prisma.notification.count({ where: { userId: s.hrB.userId, title: 'Ticket Reply' } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: s.empA.userId, link: { contains: ticketId }, title: 'Ticket Reply' } })).toBe(0);

    // Once HR answers, only HR (the person handling it) hears the follow-ups.
    expect((await say(s.hrA.token, 'Can you try reinstalling?')).status).toBe(201);
    expect((await say(s.empA.token, 'Reinstalled, same thing')).status).toBe(201);
    expect(await replies(s.hrA.userId)).toHaveLength(2);
    expect(await replies(adminA.userId)).toHaveLength(1);

    // A reply on a resolved ticket says so.
    await request(app)
      .patch(`/api/support/${ticketId}/status`)
      .set(auth(s.hrA.token))
      .send({ status: 'RESOLVED', resolution: 'Fixed in 1.4.2' });
    expect((await say(s.empA.token, 'It broke again')).status).toBe(201);
    const toHr = await replies(s.hrA.userId);
    expect(toHr).toHaveLength(3);
    expect(toHr.map((n) => n.message)).toContain('EmpA Test replied on "Cannot punch in", which is marked resolved.');
  });
});
