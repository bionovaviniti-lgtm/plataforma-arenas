-- Caixa e relatório financeiro, lista de espera e mural "encontrar parceiro"

-- Data e forma do pagamento (é o que entra no caixa do dia)
ALTER TABLE "bookings" ADD COLUMN "paymentMethod" TEXT,
ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "paidAt" TIMESTAMP(3);

-- O que já estava pago antes desta versão entra no caixa pela data da última alteração
UPDATE "bookings" SET "paidAt" = "updatedAt" WHERE "paid" = true AND "paidAt" IS NULL;
UPDATE "orders" SET "paidAt" = "updatedAt" WHERE "paid" = true AND "paidAt" IS NULL;

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "courtId" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "notifiedAt" TIMESTAMP(3),
    "contactedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_posts" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "sport" "Sport" NOT NULL,
    "level" TEXT NOT NULL,
    "category" TEXT,
    "lookingFor" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "message" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_entries" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_closings" (
    "id" SERIAL NOT NULL,
    "arenaId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "expectedCashCents" INTEGER NOT NULL,
    "countedCashCents" INTEGER NOT NULL,
    "totalInCents" INTEGER NOT NULL,
    "totalOutCents" INTEGER NOT NULL,
    "notes" TEXT,
    "userId" INTEGER,
    "userName" TEXT,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_closings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_code_key" ON "waitlist_entries"("code");
-- CreateIndex
CREATE INDEX "waitlist_entries_arenaId_status_startsAt_idx" ON "waitlist_entries"("arenaId", "status", "startsAt");
-- CreateIndex
CREATE INDEX "waitlist_entries_courtId_startsAt_idx" ON "waitlist_entries"("courtId", "startsAt");
-- CreateIndex
CREATE UNIQUE INDEX "partner_posts_code_key" ON "partner_posts"("code");
-- CreateIndex
CREATE INDEX "partner_posts_arenaId_status_startsAt_idx" ON "partner_posts"("arenaId", "status", "startsAt");
-- CreateIndex
CREATE INDEX "cash_entries_arenaId_occurredAt_idx" ON "cash_entries"("arenaId", "occurredAt");
-- CreateIndex
CREATE UNIQUE INDEX "cash_closings_arenaId_date_key" ON "cash_closings"("arenaId", "date");

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
