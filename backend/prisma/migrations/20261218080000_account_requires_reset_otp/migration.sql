-- Fast and bulk password resets (2026-12-18): sign-in is blocked until the employee sets a new password with an e-mail
-- code. The schema column had no migration of its own.
-- AlterTable
ALTER TABLE "user_accounts" ADD COLUMN     "requires_reset_otp" BOOLEAN NOT NULL DEFAULT false;
