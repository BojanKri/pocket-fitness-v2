-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'SESSION_FEEDBACK';

-- AlterTable
ALTER TABLE "TrainingSession" ADD COLUMN     "feedbackAt" TIMESTAMP(3),
ADD COLUMN     "feedbackDurationMin" INTEGER,
ADD COLUMN     "feedbackFeeling" INTEGER,
ADD COLUMN     "feedbackNote" TEXT,
ADD COLUMN     "feedbackRpe" INTEGER;

-- AlterTable
ALTER TABLE "WorkoutItemExercise" ADD COLUMN     "target" JSONB;

-- CreateTable
CREATE TABLE "SessionSetLog" (
    "sessionId" UUID NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "setIndex" INTEGER NOT NULL,
    "exerciseId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "reps" INTEGER,
    "seconds" INTEGER,
    "kg" DOUBLE PRECISION,
    "loggedById" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionSetLog_pkey" PRIMARY KEY ("sessionId","exerciseKey","setIndex")
);

-- CreateIndex
CREATE INDEX "SessionSetLog_clientId_exerciseId_idx" ON "SessionSetLog"("clientId", "exerciseId");

-- AddForeignKey
ALTER TABLE "SessionSetLog" ADD CONSTRAINT "SessionSetLog_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionSetLog" ADD CONSTRAINT "SessionSetLog_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
