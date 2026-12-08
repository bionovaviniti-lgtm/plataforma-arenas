-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPERADMIN', 'ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR', 'ATTENDANT');

-- CreateEnum
CREATE TYPE "ArenaStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Sport" AS ENUM ('BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('ONLINE', 'ADMIN');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('RECEIVED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CircuitStatus" AS ENUM ('PLANNING', 'ACTIVE', 'FINISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CircuitPeriod" AS ENUM ('QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "Modality" AS ENUM ('MALE', 'FEMALE', 'MIXED', 'OPEN');

-- CreateEnum
CREATE TYPE "ParticipantType" AS ENUM ('FIXED_PAIR', 'ROTATING');

-- CreateEnum
CREATE TYPE "StageStatus" AS ENUM ('PLANNING', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'IN_PROGRESS', 'FINISHED');

-- CreateEnum
CREATE TYPE "StageFormat" AS ENUM ('GROUPS', 'GROUPS_KNOCKOUT', 'KNOCKOUT');

-- CreateEnum
CREATE TYPE "StageCategoryStatus" AS ENUM ('REGISTRATION', 'GROUPS_CONFIRMED', 'KNOCKOUT_CONFIRMED', 'HOMOLOGATED');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('ACTIVE', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "MatchPhase" AS ENUM ('GROUP', 'KNOCKOUT');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'FINISHED', 'WALKOVER', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MatchSide" AS ENUM ('A', 'B');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'ORGANIZER',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER,
    "userId" INTEGER,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT,
    "details" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "arenas" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "customDomain" TEXT,
    "name" TEXT NOT NULL,
    "logoUrl" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#2B7769',
    "secondaryColor" TEXT NOT NULL DEFAULT '#DC6C2B',
    "accentColor" TEXT NOT NULL DEFAULT '#DED47E',
    "instagram" TEXT,
    "whatsapp" TEXT,
    "city" TEXT,
    "address" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "sports" JSONB NOT NULL DEFAULT '["BEACH_TENNIS"]',
    "modules" JSONB NOT NULL DEFAULT '{"tournaments":true,"bookings":true,"menu":true}',
    "bookingSettings" JSONB NOT NULL DEFAULT '{"minAdvanceMinutes":60,"maxDaysAhead":30,"cancelUntilHours":2,"requireConfirmation":true,"maxActivePerPhone":3}',
    "menuSettings" JSONB NOT NULL DEFAULT '{"ordersEnabled":true}',
    "status" "ArenaStatus" NOT NULL DEFAULT 'TRIAL',
    "plan" TEXT,
    "monthlyPriceCents" INTEGER,
    "nextDueDate" TIMESTAMP(3),
    "billingNotes" TEXT,
    "orderSeq" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "arenas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seasons" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "circuits" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "seasonId" INTEGER,
    "period" "CircuitPeriod" NOT NULL DEFAULT 'ANNUAL',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "status" "CircuitStatus" NOT NULL DEFAULT 'PLANNING',
    "rules" TEXT,
    "rankingConfig" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "circuits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sport" "Sport" NOT NULL DEFAULT 'BEACH_TENNIS',
    "modality" "Modality" NOT NULL DEFAULT 'OPEN',
    "participantType" "ParticipantType" NOT NULL DEFAULT 'FIXED_PAIR',
    "rules" TEXT,
    "minParticipants" INTEGER NOT NULL DEFAULT 3,
    "maxParticipants" INTEGER,
    "groupSize" INTEGER NOT NULL DEFAULT 4,
    "minGroupSize" INTEGER NOT NULL DEFAULT 3,
    "maxGroupSize" INTEGER NOT NULL DEFAULT 5,
    "qualifiersPerGroup" INTEGER NOT NULL DEFAULT 2,
    "tiebreakers" JSONB NOT NULL DEFAULT '["WINS","SET_DIFF","GAME_DIFF","HEAD_TO_HEAD"]',
    "standingPoints" JSONB NOT NULL DEFAULT '{"win":1,"loss":0}',
    "scoreFormat" JSONB NOT NULL DEFAULT '{"unit":"GAMES","setsToWin":1,"target":6,"winBy":1}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "circuit_categories" (
    "circuitId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,

    CONSTRAINT "circuit_categories_pkey" PRIMARY KEY ("circuitId","categoryId")
);

-- CreateTable
CREATE TABLE "athletes" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL,
    "nickname" TEXT,
    "photoUrl" TEXT,
    "birthDate" TIMESTAMP(3),
    "phone" TEXT,
    "email" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "athletes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "athlete_categories" (
    "athleteId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,

    CONSTRAINT "athlete_categories_pkey" PRIMARY KEY ("athleteId","categoryId")
);

-- CreateTable
CREATE TABLE "pairs" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "athlete1Id" INTEGER NOT NULL,
    "athlete2Id" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pairs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stages" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "circuitId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "location" TEXT,
    "registrationStart" TIMESTAMP(3),
    "registrationEnd" TIMESTAMP(3),
    "format" "StageFormat" NOT NULL DEFAULT 'GROUPS_KNOCKOUT',
    "status" "StageStatus" NOT NULL DEFAULT 'PLANNING',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_categories" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "stageId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "participantType" "ParticipantType" NOT NULL,
    "groupSize" INTEGER NOT NULL,
    "minGroupSize" INTEGER NOT NULL,
    "maxGroupSize" INTEGER NOT NULL,
    "qualifiersPerGroup" INTEGER NOT NULL,
    "tiebreakers" JSONB NOT NULL,
    "standingPoints" JSONB NOT NULL,
    "scoreFormat" JSONB NOT NULL,
    "scoringRuleId" INTEGER,
    "status" "StageCategoryStatus" NOT NULL DEFAULT 'REGISTRATION',
    "placementOverrides" JSONB,
    "groupsConfirmedAt" TIMESTAMP(3),
    "knockoutConfirmedAt" TIMESTAMP(3),
    "homologatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stage_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registrations" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "stageCategoryId" INTEGER NOT NULL,
    "pairId" INTEGER,
    "athleteId" INTEGER,
    "seed" INTEGER,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "groups" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "stageCategoryId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_participants" (
    "id" SERIAL NOT NULL,
    "groupId" INTEGER NOT NULL,
    "registrationId" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,

    CONSTRAINT "group_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "stageCategoryId" INTEGER NOT NULL,
    "groupId" INTEGER,
    "phase" "MatchPhase" NOT NULL,
    "round" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "pairingKey" TEXT NOT NULL,
    "sideA1Id" INTEGER,
    "sideA2Id" INTEGER,
    "sideB1Id" INTEGER,
    "sideB2Id" INTEGER,
    "bracketPosition" INTEGER,
    "nextMatchId" INTEGER,
    "nextSide" "MatchSide",
    "isBye" BOOLEAN NOT NULL DEFAULT false,
    "status" "MatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "winnerSide" "MatchSide",
    "court" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_results" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "matchId" INTEGER NOT NULL,
    "sets" JSONB NOT NULL,
    "setsA" INTEGER NOT NULL,
    "setsB" INTEGER NOT NULL,
    "gamesA" INTEGER NOT NULL,
    "gamesB" INTEGER NOT NULL,
    "winnerSide" "MatchSide" NOT NULL,
    "walkover" BOOLEAN NOT NULL DEFAULT false,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "recordedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_standings" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "groupId" INTEGER NOT NULL,
    "registrationId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "played" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "points" INTEGER NOT NULL DEFAULT 0,
    "setsWon" INTEGER NOT NULL DEFAULT 0,
    "setsLost" INTEGER NOT NULL DEFAULT 0,
    "gamesWon" INTEGER NOT NULL DEFAULT 0,
    "gamesLost" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_standings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring_rules" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "circuitId" INTEGER,
    "categoryId" INTEGER,
    "stageId" INTEGER,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "placements" JSONB NOT NULL,
    "participationPoints" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pointsPerWin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rounding" TEXT NOT NULL DEFAULT 'NONE',
    "minMatchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scoring_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "athlete_stage_points" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "athleteId" INTEGER NOT NULL,
    "stageCategoryId" INTEGER NOT NULL,
    "registrationId" INTEGER,
    "circuitId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "placement" INTEGER NOT NULL,
    "placementPoints" DOUBLE PRECISION NOT NULL,
    "participationPoints" DOUBLE PRECISION NOT NULL,
    "winPoints" DOUBLE PRECISION NOT NULL,
    "totalPoints" DOUBLE PRECISION NOT NULL,
    "wins" INTEGER NOT NULL,
    "losses" INTEGER NOT NULL,
    "scoringSnapshot" JSONB NOT NULL,
    "homologatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "athlete_stage_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rankings" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "circuitId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "athleteId" INTEGER NOT NULL,
    "position" INTEGER,
    "totalPoints" DOUBLE PRECISION NOT NULL,
    "stagesPlayed" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "losses" INTEGER NOT NULL,
    "bestPlacement" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rankings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_history" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "circuitId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "athleteId" INTEGER NOT NULL,
    "stageId" INTEGER,
    "position" INTEGER NOT NULL,
    "totalPoints" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ranking_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courts" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "sports" JSONB NOT NULL DEFAULT '["BEACH_TENNIS"]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "court_hours" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "courtId" INTEGER NOT NULL,
    "weekday" INTEGER NOT NULL,
    "openTime" TEXT NOT NULL,
    "closeTime" TEXT NOT NULL,
    "slotMinutes" INTEGER NOT NULL DEFAULT 60,
    "priceCents" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "court_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "court_blocks" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "courtId" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "court_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "courtId" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "sport" "Sport",
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING',
    "source" "BookingSource" NOT NULL DEFAULT 'ONLINE',
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "code" TEXT NOT NULL,
    "seriesId" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_categories" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "menu_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_items" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER NOT NULL,
    "imageUrl" TEXT,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "location" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'RECEIVED',
    "totalCents" INTEGER NOT NULL,
    "notes" TEXT,
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "paymentMethod" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ONLINE',
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "menuItemId" INTEGER,
    "name" TEXT NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "notes" TEXT,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE INDEX "admin_users_arenaId_idx" ON "admin_users"("arenaId");

-- CreateIndex
CREATE INDEX "audit_logs_arenaId_createdAt_idx" ON "audit_logs"("arenaId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "arenas_slug_key" ON "arenas"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "arenas_customDomain_key" ON "arenas"("customDomain");

-- CreateIndex
CREATE UNIQUE INDEX "seasons_arenaId_name_key" ON "seasons"("arenaId", "name");

-- CreateIndex
CREATE INDEX "circuits_arenaId_idx" ON "circuits"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_arenaId_name_key" ON "categories"("arenaId", "name");

-- CreateIndex
CREATE INDEX "athletes_fullName_idx" ON "athletes"("fullName");

-- CreateIndex
CREATE INDEX "athletes_arenaId_idx" ON "athletes"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "pairs_athlete1Id_athlete2Id_key" ON "pairs"("athlete1Id", "athlete2Id");

-- CreateIndex
CREATE INDEX "stages_circuitId_idx" ON "stages"("circuitId");

-- CreateIndex
CREATE INDEX "stages_arenaId_idx" ON "stages"("arenaId");

-- CreateIndex
CREATE INDEX "stage_categories_arenaId_idx" ON "stage_categories"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "stage_categories_stageId_categoryId_key" ON "stage_categories"("stageId", "categoryId");

-- CreateIndex
CREATE INDEX "registrations_arenaId_idx" ON "registrations"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "registrations_stageCategoryId_pairId_key" ON "registrations"("stageCategoryId", "pairId");

-- CreateIndex
CREATE UNIQUE INDEX "registrations_stageCategoryId_athleteId_key" ON "registrations"("stageCategoryId", "athleteId");

-- CreateIndex
CREATE UNIQUE INDEX "groups_stageCategoryId_name_key" ON "groups"("stageCategoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "group_participants_registrationId_key" ON "group_participants"("registrationId");

-- CreateIndex
CREATE INDEX "matches_groupId_idx" ON "matches"("groupId");

-- CreateIndex
CREATE INDEX "matches_arenaId_idx" ON "matches"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "matches_stageCategoryId_pairingKey_key" ON "matches"("stageCategoryId", "pairingKey");

-- CreateIndex
CREATE INDEX "match_results_matchId_current_idx" ON "match_results"("matchId", "current");

-- CreateIndex
CREATE UNIQUE INDEX "group_standings_registrationId_key" ON "group_standings"("registrationId");

-- CreateIndex
CREATE INDEX "scoring_rules_arenaId_idx" ON "scoring_rules"("arenaId");

-- CreateIndex
CREATE INDEX "athlete_stage_points_circuitId_categoryId_idx" ON "athlete_stage_points"("circuitId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "athlete_stage_points_athleteId_stageCategoryId_key" ON "athlete_stage_points"("athleteId", "stageCategoryId");

-- CreateIndex
CREATE INDEX "rankings_circuitId_categoryId_position_idx" ON "rankings"("circuitId", "categoryId", "position");

-- CreateIndex
CREATE INDEX "rankings_arenaId_idx" ON "rankings"("arenaId");

-- CreateIndex
CREATE UNIQUE INDEX "rankings_circuitId_categoryId_athleteId_key" ON "rankings"("circuitId", "categoryId", "athleteId");

-- CreateIndex
CREATE INDEX "ranking_history_athleteId_circuitId_categoryId_idx" ON "ranking_history"("athleteId", "circuitId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "courts_arenaId_name_key" ON "courts"("arenaId", "name");

-- CreateIndex
CREATE INDEX "court_hours_courtId_weekday_idx" ON "court_hours"("courtId", "weekday");

-- CreateIndex
CREATE INDEX "court_blocks_courtId_startsAt_idx" ON "court_blocks"("courtId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_code_key" ON "bookings"("code");

-- CreateIndex
CREATE INDEX "bookings_arenaId_startsAt_idx" ON "bookings"("arenaId", "startsAt");

-- CreateIndex
CREATE INDEX "bookings_courtId_startsAt_idx" ON "bookings"("courtId", "startsAt");

-- CreateIndex
CREATE INDEX "bookings_seriesId_idx" ON "bookings"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "menu_categories_arenaId_name_key" ON "menu_categories"("arenaId", "name");

-- CreateIndex
CREATE INDEX "menu_items_arenaId_categoryId_idx" ON "menu_items"("arenaId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

-- CreateIndex
CREATE INDEX "orders_arenaId_status_createdAt_idx" ON "orders"("arenaId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "orders_arenaId_number_key" ON "orders"("arenaId", "number");

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_arenaId_fkey" FOREIGN KEY ("arenaId") REFERENCES "arenas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circuits" ADD CONSTRAINT "circuits_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "seasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circuit_categories" ADD CONSTRAINT "circuit_categories_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circuit_categories" ADD CONSTRAINT "circuit_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_categories" ADD CONSTRAINT "athlete_categories_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "athletes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_categories" ADD CONSTRAINT "athlete_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairs" ADD CONSTRAINT "pairs_athlete1Id_fkey" FOREIGN KEY ("athlete1Id") REFERENCES "athletes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairs" ADD CONSTRAINT "pairs_athlete2Id_fkey" FOREIGN KEY ("athlete2Id") REFERENCES "athletes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stages" ADD CONSTRAINT "stages_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_categories" ADD CONSTRAINT "stage_categories_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_categories" ADD CONSTRAINT "stage_categories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_categories" ADD CONSTRAINT "stage_categories_scoringRuleId_fkey" FOREIGN KEY ("scoringRuleId") REFERENCES "scoring_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_stageCategoryId_fkey" FOREIGN KEY ("stageCategoryId") REFERENCES "stage_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_pairId_fkey" FOREIGN KEY ("pairId") REFERENCES "pairs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "athletes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_stageCategoryId_fkey" FOREIGN KEY ("stageCategoryId") REFERENCES "stage_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_participants" ADD CONSTRAINT "group_participants_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_participants" ADD CONSTRAINT "group_participants_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_stageCategoryId_fkey" FOREIGN KEY ("stageCategoryId") REFERENCES "stage_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_nextMatchId_fkey" FOREIGN KEY ("nextMatchId") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_standings" ADD CONSTRAINT "group_standings_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_standings" ADD CONSTRAINT "group_standings_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring_rules" ADD CONSTRAINT "scoring_rules_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring_rules" ADD CONSTRAINT "scoring_rules_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring_rules" ADD CONSTRAINT "scoring_rules_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_stage_points" ADD CONSTRAINT "athlete_stage_points_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "athletes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_stage_points" ADD CONSTRAINT "athlete_stage_points_stageCategoryId_fkey" FOREIGN KEY ("stageCategoryId") REFERENCES "stage_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_stage_points" ADD CONSTRAINT "athlete_stage_points_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_stage_points" ADD CONSTRAINT "athlete_stage_points_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_stage_points" ADD CONSTRAINT "athlete_stage_points_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rankings" ADD CONSTRAINT "rankings_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rankings" ADD CONSTRAINT "rankings_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rankings" ADD CONSTRAINT "rankings_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "athletes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_circuitId_fkey" FOREIGN KEY ("circuitId") REFERENCES "circuits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_athleteId_fkey" FOREIGN KEY ("athleteId") REFERENCES "athletes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "court_hours" ADD CONSTRAINT "court_hours_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "court_blocks" ADD CONSTRAINT "court_blocks_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "courts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "menu_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

