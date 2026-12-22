-- E-mail switches (the user, 2026-12-22): each kind of e-mail can be switched off on the E-mail settings page
-- (mail_switches - no row = on), an address can be kept off every e-mail (mail_blocked_addresses), a waiting e-mail
-- knows its kind so the worker drops it once that kind is off (mail_retries.mail_key - null on e-mails kept before),
-- and the page has an access area of its own (EMAIL_SETTINGS - nobody gets it by itself).

-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'EMAIL_SETTINGS';

-- AlterTable
ALTER TABLE "mail_retries" ADD COLUMN     "mail_key" TEXT;

-- CreateTable
CREATE TABLE "mail_switches" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "mail_switches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_blocked_addresses" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "mail_blocked_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mail_switches_key_key" ON "mail_switches"("key");

-- CreateIndex
CREATE UNIQUE INDEX "mail_blocked_addresses_email_key" ON "mail_blocked_addresses"("email");
