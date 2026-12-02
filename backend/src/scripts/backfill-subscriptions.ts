/**
 * One-time backfill: give every company WITHOUT a subscription row a 30-day
 * TRIAL. MUST run on prod BEFORE deploying the fail-closed subscription gate,
 * or every legacy tenant's mutating requests start returning 402.
 *
 * Usage:
 *   npx tsx src/scripts/backfill-subscriptions.ts           # dry run
 *   npx tsx src/scripts/backfill-subscriptions.ts --apply   # write changes
 */
import prisma from '../lib/prisma';

const APPLY = process.argv.includes('--apply');
const TRIAL_DAYS = 30;

async function main() {
  console.log(`[backfill-subscriptions] ${APPLY ? 'APPLY' : 'DRY RUN'} — trial ${TRIAL_DAYS} days`);

  // The trial needs a plan to hang off. Create STARTER if the pricing seed
  // hasn't run (price mirrors seed-pricing.ts).
  let plan = await prisma.plan.findUnique({ where: { type: 'STARTER' } });
  if (!plan) {
    if (!APPLY) {
      console.log('Would create missing STARTER plan');
    } else {
      plan = await prisma.plan.create({
        data: { type: 'STARTER', name: 'Starter', pricePerEmployee: 49, features: [] },
      });
      console.log('Created missing STARTER plan', plan.id);
    }
  }

  const companies = await prisma.company.findMany({
    where: { subscription: null },
    select: { id: true, name: true, isActive: true },
  });

  if (companies.length === 0) {
    console.log('All companies already have a subscription. Nothing to do.');
    return;
  }

  const trialEndDate = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
  for (const company of companies) {
    console.log(`- ${company.name} (${company.id})${company.isActive ? '' : ' [inactive]'} → TRIAL until ${trialEndDate.toISOString().slice(0, 10)}`);
    if (APPLY && plan) {
      await prisma.subscription.create({
        data: {
          companyId: company.id,
          planId: plan.id,
          status: 'TRIAL',
          trialEndDate,
          employeeCount: 0,
          basePrice: 0,
          subtotal: 0,
          total: 0,
        },
      });
    }
  }

  console.log(`${APPLY ? 'Backfilled' : 'Would backfill'} ${companies.length} compan${companies.length === 1 ? 'y' : 'ies'}.`);
  if (!APPLY) console.log('Re-run with --apply to write.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
