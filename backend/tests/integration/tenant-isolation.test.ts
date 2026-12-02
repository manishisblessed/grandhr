/**
 * Tenant-isolation integration tests: every case asserts that company A's
 * users can neither read nor write company B's data, that company-less
 * accounts are rejected outright, and that roles cannot be escalated.
 *
 * Needs a real Postgres (vitest env points DATABASE_URL at
 * postgresql://test:test@localhost:5432/test). Run with RUN_INTEGRATION=1 —
 * CI provides a postgres:16 service; locally:
 *   docker run -d -p 5432:5432 -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test postgres:16
 *   npx prisma db push && RUN_INTEGRATION=1 npm test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index';
import prisma from '../../src/lib/prisma';
import { seedTenants, resetDb, type SeededTenants } from './helpers/seed';

const runIntegration = process.env.RUN_INTEGRATION === '1';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe.runIf(runIntegration)('tenant isolation', () => {
  let s: SeededTenants;

  beforeAll(async () => {
    s = await seedTenants();
  });

  afterAll(async () => {
    await resetDb();
    await prisma.$disconnect();
  });

  // ---- fail-closed authentication -----------------------------------------

  it('rejects a company-less account outright (fail closed)', async () => {
    const res = await request(app).get('/api/employees').set(auth(s.orphan.token));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_COMPANY');
  });

  it('410s the retired public register endpoint', async () => {
    const res = await request(app).post('/api/auth/register').send({
      email: 'new@test.local',
      password: 'Whatever-1234',
      firstName: 'New',
      lastName: 'User',
    });
    expect(res.status).toBe(410);
  });

  it('uses the DB role, not the JWT claim (forged SUPER_ADMIN)', async () => {
    const res = await request(app).get('/api/employees').set(auth(s.forgedEmpA.token));
    // DB says EMPLOYEE in company A: request succeeds but is tenant-scoped.
    expect(res.status).toBe(200);
    const emails = res.body.employees.map((e: any) => e.email);
    expect(emails).not.toContain('emp.b@test.local');
    expect(emails).not.toContain('hr.b@test.local');
  });

  // ---- cross-tenant reads ---------------------------------------------------

  it('scopes employee lists to the caller company', async () => {
    const res = await request(app).get('/api/employees?limit=100').set(auth(s.hrA.token));
    expect(res.status).toBe(200);
    const emails = res.body.employees.map((e: any) => e.email);
    expect(emails).toContain('emp.a@test.local');
    expect(emails).not.toContain('emp.b@test.local');
  });

  it('scopes leave lists to the caller company', async () => {
    const res = await request(app).get('/api/leaves?limit=100').set(auth(s.hrA.token));
    expect(res.status).toBe(200);
    const ids = res.body.leaves.map((l: any) => l.id);
    expect(ids).not.toContain(s.leaveB.id);
  });

  it('lets super admin see across tenants', async () => {
    const res = await request(app).get('/api/employees?limit=100').set(auth(s.superAdmin.token));
    expect(res.status).toBe(200);
    const emails = res.body.employees.map((e: any) => e.email);
    expect(emails).toContain('emp.a@test.local');
    expect(emails).toContain('emp.b@test.local');
  });

  it('hides another company subscription (pricing)', async () => {
    const res = await request(app)
      .get(`/api/pricing/subscription/${s.companyB.id}`)
      .set(auth(s.hrA.token));
    expect(res.status).toBe(403);
  });

  // ---- cross-tenant writes --------------------------------------------------

  it('blocks payroll creation for another company employee', async () => {
    const res = await request(app)
      .post('/api/payroll')
      .set(auth(s.hrA.token))
      .send({ employeeId: s.empB.employeeId, month: 1, year: 2026, baseSalary: 50000 });
    expect(res.status).toBe(404);
  });

  it('blocks cancelling another company leave', async () => {
    const res = await request(app)
      .post(`/api/leaves/${s.leaveB.id}/cancel`)
      .set(auth(s.hrA.token));
    expect(res.status).toBe(404);
  });

  it('blocks notifications to another company user', async () => {
    const res = await request(app)
      .post('/api/notifications')
      .set(auth(s.hrA.token))
      .send({ userId: s.empB.userId, title: 'Hi', message: 'Phish' });
    expect(res.status).toBe(404);
  });

  // ---- templates (the salary-leak endpoint) ---------------------------------

  it('hides another company template from preview', async () => {
    const res = await request(app)
      .post(`/api/templates/${s.templateB.id}/preview`)
      .set(auth(s.hrA.token))
      .send({ employeeId: s.empA.employeeId });
    expect(res.status).toBe(404);
  });

  it('blocks preview of a global template against another company employee', async () => {
    const res = await request(app)
      .post(`/api/templates/${s.templateGlobal.id}/preview`)
      .set(auth(s.hrA.token))
      .send({ employeeId: s.empB.employeeId });
    expect(res.status).toBe(404);
  });

  it('blocks plain employees from template preview entirely', async () => {
    const res = await request(app)
      .post(`/api/templates/${s.templateGlobal.id}/preview`)
      .set(auth(s.empA.token))
      .send({ employeeId: s.empA.employeeId });
    expect(res.status).toBe(403);
  });

  it('blocks editing and deleting another company template', async () => {
    const put = await request(app)
      .put(`/api/templates/${s.templateB.id}`)
      .set(auth(s.hrA.token))
      .send({ name: 'Hijacked' });
    expect(put.status).toBe(404);

    const del = await request(app)
      .delete(`/api/templates/${s.templateB.id}`)
      .set(auth(s.hrA.token));
    expect(del.status).toBe(404);
  });

  it('blocks non-platform users from editing built-in templates', async () => {
    const res = await request(app)
      .put(`/api/templates/${s.templateGlobal.id}`)
      .set(auth(s.hrA.token))
      .send({ htmlBody: '<script>bad</script>' });
    expect(res.status).toBe(403);
  });

  // ---- role escalation --------------------------------------------------------

  it('blocks HR from minting company admins', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set(auth(s.hrA.token))
      .send({
        email: 'evil.admin@test.local',
        firstName: 'Evil',
        lastName: 'Admin',
        role: 'COMPANY_ADMIN',
      });
    expect(res.status).toBe(403);
  });

  it('ignores admin.role smuggled into company registration', async () => {
    const res = await request(app)
      .post('/api/company/register')
      .send({
        company: { name: 'Gamma Ltd', email: 'gamma@test.local' },
        admin: {
          email: 'gamma.admin@test.local',
          password: 'Str0ng-Password-!234',
          firstName: 'Gamma',
          lastName: 'Admin',
          role: 'EMPLOYEE',
        },
      });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('COMPANY_ADMIN');
  });

  it('blocks a cross-tenant manager reference on employee creation', async () => {
    const res = await request(app)
      .post('/api/employees')
      .set(auth(s.hrA.token))
      .send({
        email: 'new.emp@test.local',
        firstName: 'New',
        lastName: 'Emp',
        managerId: s.empB.employeeId,
      });
    expect(res.status).toBe(400);
  });
});
