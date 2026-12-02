-- AlterTable
ALTER TABLE "attendance_summaries" ADD COLUMN     "payableDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "unpaidDays" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

