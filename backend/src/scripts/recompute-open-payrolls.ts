/**
 * One-time backfill after the payable-days payroll fix: payrolls computed with
 * the old formula (only PRESENT days paid) underpaid by roughly a quarter.
 * This recomputes every UNLOCKED payroll of the current month through the
 * fixed engine. Locked payrolls are immutable history and are never touched.
 *
 * Usage (from backend/):
 *   npx ts-node src/scripts/recompute-open-payrolls.ts            # dry run
 *   npx ts-node src/scripts/recompute-open-payrolls.ts --apply    # recompute
 *   npx ts-node src/scripts/recompute-open-payrolls.ts --apply --month 11 --year 2026
 */
import prisma, { toNumber } from '../lib/prisma';
import { PayrollService } from '../modules/payroll/services/payroll.service';

function argValue(flag: string): number | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1 || !process.argv[i + 1]) return undefined;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) ? n : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const now = new Date();
  const month = argValue('--month') ?? now.getMonth() + 1;
  const year = argValue('--year') ?? now.getFullYear();

  const open = await prisma.payroll.findMany({
    where: { month, year, isLocked: false },
    select: {
      id: true,
      employeeId: true,
      netSalary: true,
      employee: { select: { firstName: true, lastName: true, companyId: true } },
    },
  });

  console.log(`Unlocked payrolls for ${month}/${year}: ${open.length}`);
  if (open.length === 0) return;

  let changed = 0;
  let failed = 0;
  for (const p of open) {
    const name = `${p.employee.firstName} ${p.employee.lastName}`;
    if (!apply) {
      console.log(`- would recompute ${name} (current net ${p.netSalary})`);
      continue;
    }
    try {
      const updated = await PayrollService.calculatePayroll(p.employeeId, month, year);
      const delta = Math.round((toNumber(updated.netSalary) - toNumber(p.netSalary)) * 100) / 100;
      console.log(`- ${name}: net ${p.netSalary} → ${updated.netSalary} (${delta >= 0 ? '+' : ''}${delta})`);
      if (delta !== 0) changed++;
    } catch (err: any) {
      failed++;
      console.warn(`  ! ${name}: ${err?.message}`);
    }
  }

  if (!apply) {
    console.log('\nDry run only. Re-run with --apply to recompute.');
  } else {
    console.log(`\nDone. Recomputed ${open.length - failed}, net amount changed for ${changed}, failures: ${failed}.`);
  }
}

main()
  .catch((err) => {
    console.error('recompute-open-payrolls failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
