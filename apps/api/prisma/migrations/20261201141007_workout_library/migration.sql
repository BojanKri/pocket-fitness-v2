-- CreateEnum
CREATE TYPE "MuscleGroup" AS ENUM ('CHEST', 'BACK', 'LATS', 'TRAPS', 'SHOULDERS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'CORE', 'OBLIQUES', 'LOWER_BACK', 'GLUTES', 'QUADS', 'HAMSTRINGS', 'CALVES', 'ADDUCTORS', 'ABDUCTORS', 'HIP_FLEXORS', 'FULL_BODY');

-- CreateEnum
CREATE TYPE "MovementPattern" AS ENUM ('PUSH', 'PULL', 'SQUAT', 'HINGE', 'LUNGE', 'CARRY', 'ROTATION', 'CORE', 'CARDIO', 'MOBILITY', 'ISOLATION');

-- CreateEnum
CREATE TYPE "Equipment" AS ENUM ('BODYWEIGHT', 'BARBELL', 'DUMBBELL', 'KETTLEBELL', 'CABLE', 'MACHINE', 'BAND', 'SMITH', 'BENCH', 'BALL', 'OTHER');

-- CreateEnum
CREATE TYPE "WorkoutFocus" AS ENUM ('PUSH', 'PULL', 'LEGS', 'UPPER', 'LOWER', 'FULL_BODY', 'CORE', 'CARDIO', 'MOBILITY');

-- CreateTable
CREATE TABLE "Exercise" (
    "id" UUID NOT NULL,
    "ownerId" UUID,
    "copiedFromId" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "muscles" "MuscleGroup"[],
    "pattern" "MovementPattern",
    "equipment" "Equipment",
    "videoUrl" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutTemplate" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "focuses" "WorkoutFocus"[],
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkoutTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutBlock" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "WorkoutBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutItem" (
    "id" UUID NOT NULL,
    "blockId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "WorkoutItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutItemExercise" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "exerciseId" UUID NOT NULL,
    "prescription" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "WorkoutItemExercise_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Exercise_ownerId_archivedAt_idx" ON "Exercise"("ownerId", "archivedAt");

-- CreateIndex
CREATE INDEX "Exercise_copiedFromId_idx" ON "Exercise"("copiedFromId");

-- CreateIndex
CREATE INDEX "WorkoutTemplate_ownerId_archivedAt_updatedAt_idx" ON "WorkoutTemplate"("ownerId", "archivedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "WorkoutBlock_templateId_position_idx" ON "WorkoutBlock"("templateId", "position");

-- CreateIndex
CREATE INDEX "WorkoutItem_blockId_position_idx" ON "WorkoutItem"("blockId", "position");

-- CreateIndex
CREATE INDEX "WorkoutItemExercise_itemId_position_idx" ON "WorkoutItemExercise"("itemId", "position");

-- CreateIndex
CREATE INDEX "WorkoutItemExercise_exerciseId_idx" ON "WorkoutItemExercise"("exerciseId");

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_copiedFromId_fkey" FOREIGN KEY ("copiedFromId") REFERENCES "Exercise"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutTemplate" ADD CONSTRAINT "WorkoutTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutBlock" ADD CONSTRAINT "WorkoutBlock_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WorkoutTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutItem" ADD CONSTRAINT "WorkoutItem_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "WorkoutBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutItemExercise" ADD CONSTRAINT "WorkoutItemExercise_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "WorkoutItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutItemExercise" ADD CONSTRAINT "WorkoutItemExercise_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
