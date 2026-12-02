/**
 * One-time backfill after the leave-accrual fix: policies created without an
 * accrualRate yield a 0 balance, so every leave application was rejected for
 * those companies. This script:
 *   1. Sets accrualRate = maxDays / 12 on every active policy missing one
 *      (except LOP, which has no quota).
 *   2. Recomputes the current year's balances for every active employee and
 *      quota leave type, so the fix is visible immediately.
 *
 * Balances only move toward their correct (higher) value — carry-forward now
 * reads the prior year, and accrual includes the current month.
 *
 * Usage (from backend/):
 *   npx ts-node src/scripts/backfill-leave-policies.ts          # dry run
 *   npx ts-node src/scripts/backfill-leave-policies.ts --apply  # write
 */
import prisma from '../lib/prisma';
import { LeaveBalanceService } from '../modules/leave/services/leave-balance.service';

async function main() {
  const apply = process.argv.includes('--apply');
  const year = new Date().getFullYear();

  // ---- 1. Policies missing an accrual rate --------------------------------
  const brokenPolicies = await prisma.leavePolicy.findMany({
    where: {
      isActive: true,
      accrualRate: null,
      leaveType: { not: 'LOP' },
      maxDays: { not: null },
    },
    select: { id: true, companyId: true, name: true, leaveType: true, maxDays: true },
  });

  console.log(`Policies without accrualRate: ${brokenPolicies.length}`);
  for (const p of brokenPolicies) {
    const rate = Math.round(((p.maxDays as number) / 12) * 100) / 100;
    console.log(`- [${p.companyId}] ${p.name} (${p.leaveType}): maxDays=${p.maxDays} → accrualRate=${rate}`);
    if (apply) {
      await prisma.leavePolicy.update({
        where: { id: p.id },
        data: { accrualRate: rate },
      });
    }
  }

  if (!apply) {
    console.log('\nDry run only. Re-run with --apply to update policies and recompute balances.');
    return;
  }

  // ---- 2. Recompute current-year balances ---------------------------------
  const employees = await prisma.employee.findMany({
    where: { isActive: true, companyId: { not: null } },
    select: { id: true, companyId: true },
  });

  const policiesByCompany = await prisma.leavePolicy.findMany({
    where: { isActive: true, leaveType: { not: 'LOP' } },
    select: { companyId: true, leaveType: true },
  });
  const typesByCompany = new Map<string, Set<string>>();
  for (const p of policiesByCompany) {
    if (!typesByCompany.has(p.companyId)) typesByCompany.set(p.companyId, new Set());
    typesByCompany.get(p.companyId)!.add(p.leaveType);
  }

  let recomputed = 0;
  let failed = 0;
  for (const emp of employees) {
    const types = typesByCompany.get(emp.companyId as string);
    if (!types) continue;
    for (const type of types) {
      try {
        await LeaveBalanceService.calculateBalance(emp.id, type as any, year);
        recomputed++;
      } catch (err: any) {
        failed++;
        console.warn(`  ! ${emp.id}/${type}: ${err?.message}`);
      }
    }
  }

  console.log(`\nDone. Policies updated: ${brokenPolicies.length}. Balances recomputed: ${recomputed}. Failures: ${failed}.`);
}

main()
  .catch((err) => {
    console.error('backfill-leave-policies failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
