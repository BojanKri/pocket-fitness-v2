-- CreateEnum
CREATE TYPE "SessionType" AS ENUM ('IN_PERSON', 'ONLINE_LIVE', 'SELF_GUIDED');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'MISSED');

-- CreateEnum
CREATE TYPE "RescheduleStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SESSION_SCHEDULED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_CANCELLED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_RESCHEDULED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_COMPLETED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_MISSED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_OUTCOME_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'RESCHEDULE_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE 'RESCHEDULE_ACCEPTED';
ALTER TYPE "NotificationType" ADD VALUE 'RESCHEDULE_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_COMMENT';

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" UUID NOT NULL,
    "coachId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "type" "SessionType" NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "date" DATE NOT NULL,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "title" TEXT,
    "notes" TEXT,
    "meetingUrl" TEXT,
    "workout" JSONB,
    "workoutTemplateId" UUID,
    "completedAt" TIMESTAMP(3),
    "completedById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelReason" TEXT,
    "missedAt" TIMESTAMP(3),
    "missedById" UUID,
    "clientReminderSentAt" TIMESTAMP(3),
    "coachReminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionCheck" (
    "sessionId" UUID NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionCheck_pkey" PRIMARY KEY ("sessionId","exerciseKey")
);

-- CreateTable
CREATE TABLE "RescheduleRequest" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "date" DATE NOT NULL,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "message" TEXT,
    "status" "RescheduleStatus" NOT NULL DEFAULT 'PENDING',
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RescheduleRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "sessionId" UUID,
    "body" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrainingSession_coachId_date_idx" ON "TrainingSession"("coachId", "date");

-- CreateIndex
CREATE INDEX "TrainingSession_clientId_date_idx" ON "TrainingSession"("clientId", "date");

-- CreateIndex
CREATE INDEX "TrainingSession_status_type_date_idx" ON "TrainingSession"("status", "type", "date");

-- CreateIndex
CREATE INDEX "TrainingSession_status_startAt_idx" ON "TrainingSession"("status", "startAt");

-- CreateIndex
CREATE INDEX "RescheduleRequest_sessionId_status_idx" ON "RescheduleRequest"("sessionId", "status");

-- CreateIndex
CREATE INDEX "Comment_sessionId_createdAt_idx" ON "Comment"("sessionId", "createdAt");

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_workoutTemplateId_fkey" FOREIGN KEY ("workoutTemplateId") REFERENCES "WorkoutTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionCheck" ADD CONSTRAINT "SessionCheck_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RescheduleRequest" ADD CONSTRAINT "RescheduleRequest_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RescheduleRequest" ADD CONSTRAINT "RescheduleRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
