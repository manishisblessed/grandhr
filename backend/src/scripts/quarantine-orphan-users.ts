/**
 * One-time cleanup after the fail-closed tenancy change: every non-SUPER_ADMIN
 * user without a companyId can no longer authenticate (403 NO_COMPANY), and
 * most were created through the old public /auth/register. This script
 * deactivates them, revokes their tokens, and prints the list so support can
 * re-attach any legitimate account to its company.
 *
 * Usage (from backend/):
 *   npx ts-node src/scripts/quarantine-orphan-users.ts          # dry run
 *   npx ts-node src/scripts/quarantine-orphan-users.ts --apply  # deactivate
 */
import prisma from '../lib/prisma';

async function main() {
  const apply = process.argv.includes('--apply');

  const orphans = await prisma.user.findMany({
    where: {
      companyId: null,
      role: { not: 'SUPER_ADMIN' },
    },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
      employee: { select: { id: true, firstName: true, lastName: true, companyId: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (orphans.length === 0) {
    console.log('No company-less users found. Nothing to do.');
    return;
  }

  console.log(`Found ${orphans.length} user(s) without a company:\n`);
  for (const u of orphans) {
    const name = u.employee ? `${u.employee.firstName} ${u.employee.lastName}` : '(no employee record)';
    console.log(
      `- ${u.email} | role=${u.role} | active=${u.isActive} | created=${u.createdAt.toISOString().slice(0, 10)} | ${name}` +
        (u.employee?.companyId ? ` | employee.companyId=${u.employee.companyId} (re-attachable!)` : ''),
    );
  }

  // Users whose employee record still points at a company can be repaired
  // instead of quarantined: copy employee.companyId onto the user.
  const repairable = orphans.filter((u) => u.employee?.companyId);
  if (repairable.length > 0) {
    console.log(
      `\n${repairable.length} of these have an employee.companyId and will be RE-ATTACHED to that company instead of deactivated.`,
    );
  }

  if (!apply) {
    console.log('\nDry run only. Re-run with --apply to re-attach/deactivate these users.');
    return;
  }

  let reattached = 0;
  let deactivated = 0;
  for (const u of orphans) {
    if (u.employee?.companyId) {
      await prisma.user.update({
        where: { id: u.id },
        data: { companyId: u.employee.companyId, tokenVersion: { increment: 1 } },
      });
      reattached++;
    } else {
      await prisma.user.update({
        where: { id: u.id },
        data: { isActive: false, tokenVersion: { increment: 1 } },
      });
      deactivated++;
    }
  }

  console.log(`\nDone. Re-attached ${reattached}, deactivated ${deactivated}.`);
  console.log('Deactivated accounts can be restored by support: set a companyId and isActive=true.');
}

main()
  .catch((err) => {
    console.error('quarantine-orphan-users failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
