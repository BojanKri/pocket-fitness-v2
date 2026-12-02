-- AlterTable
ALTER TABLE "CheckinInstance" ADD COLUMN     "coachSeenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CoachClient" ADD COLUMN     "coachNotes" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastActiveAt" TIMESTAMP(3);
