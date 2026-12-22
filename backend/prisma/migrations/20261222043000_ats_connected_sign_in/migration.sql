-- CreateTable
CREATE TABLE "ats_account_links" (
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "nonce_token" UUID NOT NULL,
    "identity_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "ats_account_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ats_sign_in_grants" (
    "id" SERIAL NOT NULL,
    "link_id" INTEGER NOT NULL,
    "session_id" INTEGER NOT NULL,
    "handle_token" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "challenge_hash" CHAR(43) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "consumed_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "ats_sign_in_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ats_account_links_account_id_key" ON "ats_account_links"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "ats_account_links_subject_key" ON "ats_account_links"("subject");

-- CreateIndex
CREATE UNIQUE INDEX "ats_account_links_nonce_token_key" ON "ats_account_links"("nonce_token");

-- CreateIndex
CREATE UNIQUE INDEX "ats_sign_in_grants_handle_token_key" ON "ats_sign_in_grants"("handle_token");

-- CreateIndex
CREATE UNIQUE INDEX "ats_sign_in_grants_code_hash_key" ON "ats_sign_in_grants"("code_hash");

-- CreateIndex
CREATE INDEX "ats_sign_in_grants_session_id_idx" ON "ats_sign_in_grants"("session_id");

-- CreateIndex
CREATE INDEX "ats_sign_in_grants_link_id_idx" ON "ats_sign_in_grants"("link_id");

-- AddForeignKey
ALTER TABLE "ats_account_links" ADD CONSTRAINT "ats_account_links_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ats_sign_in_grants" ADD CONSTRAINT "ats_sign_in_grants_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "ats_account_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ats_sign_in_grants" ADD CONSTRAINT "ats_sign_in_grants_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

