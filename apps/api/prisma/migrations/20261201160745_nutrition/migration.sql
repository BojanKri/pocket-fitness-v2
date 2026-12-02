-- CreateEnum
CREATE TYPE "FoodUnit" AS ENUM ('G', 'ML');

-- CreateEnum
CREATE TYPE "MealPlanStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "VariantKind" AS ENUM ('ANY', 'TRAINING', 'REST');

-- CreateEnum
CREATE TYPE "GoalSource" AS ENUM ('COACH', 'SELF');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'MEAL_PLAN_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE 'MEAL_PLAN_COMMENT';
ALTER TYPE "NotificationType" ADD VALUE 'NUTRITION_REMINDER';

-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN     "nutritionReminderSentOn" DATE,
ADD COLUMN     "nutritionReminderTime" TEXT DEFAULT '07:00';

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "mealPlanId" UUID;

-- CreateTable
CREATE TABLE "Food" (
    "id" UUID NOT NULL,
    "ownerId" UUID,
    "copiedFromId" UUID,
    "nameEn" TEXT NOT NULL,
    "nameSr" TEXT,
    "brand" TEXT,
    "unit" "FoodUnit" NOT NULL DEFAULT 'G',
    "kcal" DOUBLE PRECISION NOT NULL,
    "protein" DOUBLE PRECISION NOT NULL,
    "carbs" DOUBLE PRECISION NOT NULL,
    "fat" DOUBLE PRECISION NOT NULL,
    "fiber" DOUBLE PRECISION,
    "servingName" TEXT,
    "servingSize" DOUBLE PRECISION,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Food_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealTemplate" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MealTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealPlan" (
    "id" UUID NOT NULL,
    "coachId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "status" "MealPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "variants" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MealPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MacroGoal" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "source" "GoalSource" NOT NULL,
    "kcal" INTEGER NOT NULL,
    "protein" INTEGER NOT NULL,
    "carbs" INTEGER NOT NULL,
    "fat" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MacroGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FoodLogEntry" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "mealName" TEXT NOT NULL,
    "foodId" UUID,
    "name" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "unit" "FoodUnit" NOT NULL,
    "kcal" DOUBLE PRECISION NOT NULL,
    "protein" DOUBLE PRECISION NOT NULL,
    "carbs" DOUBLE PRECISION NOT NULL,
    "fat" DOUBLE PRECISION NOT NULL,
    "planMealKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FoodLogEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaterLog" (
    "clientId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "ml" INTEGER NOT NULL,

    CONSTRAINT "WaterLog_pkey" PRIMARY KEY ("clientId","date")
);

-- CreateIndex
CREATE INDEX "Food_ownerId_archivedAt_idx" ON "Food"("ownerId", "archivedAt");

-- CreateIndex
CREATE INDEX "MealTemplate_ownerId_idx" ON "MealTemplate"("ownerId");

-- CreateIndex
CREATE INDEX "MealPlan_clientId_status_idx" ON "MealPlan"("clientId", "status");

-- CreateIndex
CREATE INDEX "MealPlan_coachId_updatedAt_idx" ON "MealPlan"("coachId", "updatedAt");

-- CreateIndex
CREATE INDEX "MacroGoal_clientId_source_validFrom_idx" ON "MacroGoal"("clientId", "source", "validFrom");

-- CreateIndex
CREATE INDEX "FoodLogEntry_clientId_date_idx" ON "FoodLogEntry"("clientId", "date");

-- CreateIndex
CREATE INDEX "Comment_mealPlanId_createdAt_idx" ON "Comment"("mealPlanId", "createdAt");

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_mealPlanId_fkey" FOREIGN KEY ("mealPlanId") REFERENCES "MealPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Food" ADD CONSTRAINT "Food_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealTemplate" ADD CONSTRAINT "MealTemplate_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealPlan" ADD CONSTRAINT "MealPlan_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealPlan" ADD CONSTRAINT "MealPlan_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MacroGoal" ADD CONSTRAINT "MacroGoal_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoodLogEntry" ADD CONSTRAINT "FoodLogEntry_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaterLog" ADD CONSTRAINT "WaterLog_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
