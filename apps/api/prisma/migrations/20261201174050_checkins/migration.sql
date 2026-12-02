-- CreateEnum
CREATE TYPE "CheckinRecurrence" AS ENUM ('DAILY', 'EVERY_N_DAYS', 'WEEKDAYS');

-- CreateEnum
CREATE TYPE "CheckinAssignmentStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ENDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'CHECKIN_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE 'CHECKIN_SUBMITTED';
ALTER TYPE "NotificationType" ADD VALUE 'CHECKIN_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'CHECKIN_COMMENT';

-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN     "checkinReminderSentOn" DATE,
ADD COLUMN     "checkinReminderTime" TEXT DEFAULT '07:00';

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "checkinInstanceId" UUID;

-- CreateTable
CREATE TABLE "CheckinTemplate" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "questions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckinTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckinAssignment" (
    "id" UUID NOT NULL,
    "coachId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "templateId" UUID,
    "name" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "recurrence" "CheckinRecurrence" NOT NULL,
    "intervalDays" INTEGER,
    "weekdays" INTEGER[],
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "status" "CheckinAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "generatedThrough" DATE,
    "pausedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckinAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckinInstance" (
    "id" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "dueDate" DATE NOT NULL,
    "answers" JSONB,
    "questions" JSONB,
    "submittedAt" TIMESTAMP(3),
    "late" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckinInstance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckinTemplate_ownerId_name_idx" ON "CheckinTemplate"("ownerId", "name");

-- CreateIndex
CREATE INDEX "CheckinAssignment_clientId_status_idx" ON "CheckinAssignment"("clientId", "status");

-- CreateIndex
CREATE INDEX "CheckinAssignment_coachId_status_idx" ON "CheckinAssignment"("coachId", "status");

-- CreateIndex
CREATE INDEX "CheckinInstance_clientId_dueDate_idx" ON "CheckinInstance"("clientId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "CheckinInstance_assignmentId_dueDate_key" ON "CheckinInstance"("assignmentId", "dueDate");

-- CreateIndex
CREATE INDEX "Comment_checkinInstanceId_createdAt_idx" ON "Comment"("checkinInstanceId", "createdAt");

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_checkinInstanceId_fkey" FOREIGN KEY ("checkinInstanceId") REFERENCES "CheckinInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinTemplate" ADD CONSTRAINT "CheckinTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinAssignment" ADD CONSTRAINT "CheckinAssignment_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinAssignment" ADD CONSTRAINT "CheckinAssignment_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinAssignment" ADD CONSTRAINT "CheckinAssignment_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CheckinTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinInstance" ADD CONSTRAINT "CheckinInstance_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CheckinAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinInstance" ADD CONSTRAINT "CheckinInstance_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
