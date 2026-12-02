import { Prisma, PrismaClient } from '@prisma/client';
import { assertTenantQuery } from './tenantGuard';

// Money columns are Postgres numeric(12,2), surfaced by Prisma as Decimal
// objects. Their default JSON form is a string ("50000.5"), which would break
// every web/mobile client that does arithmetic on salary fields. 12,2 values
// are exactly representable as doubles, so serialize them as numbers.
(Prisma.Decimal.prototype as any).toJSON = function toJSON() {
  return this.toNumber();
};

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createClient(): PrismaClient {
  const base = new PrismaClient();
  // Defense-in-depth: assert that list queries on tenant models carry a tenant
  // filter (see lib/tenantGuard.ts). Throws in dev/test, logs in prod.
  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          assertTenantQuery(model, operation, args);
          return query(args);
        },
      },
    },
  });
  // The extension doesn't change any call signature we use; keep the
  // PrismaClient type so the ~40 importing modules don't need churn.
  return extended as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma || createClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

/** Decimal | number | null → number (money fields after the Decimal migration). */
export const toNumber = (v: Prisma.Decimal | number | string | null | undefined): number =>
  v == null ? 0 : typeof v === 'number' ? v : Number(v);

export default prisma;
