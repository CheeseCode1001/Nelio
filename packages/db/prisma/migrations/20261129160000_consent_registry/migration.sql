-- Milestone 5S slice 1: consent registry (ST-11), voice requests (VL-05), the usage log, and AI-changed outputs.

CREATE TABLE "consent_identities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'unverified',
    "method" TEXT,
    "verified_at" TIMESTAMPTZ(6),
    "consent_line" TEXT,
    "consent_matched_at" TIMESTAMPTZ(6),
    "provider_ref" TEXT,
    "paused_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "consent_identities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consent_identities_kind_check" CHECK ("kind" IN ('likeness', 'voice')),
    CONSTRAINT "consent_identities_status_check" CHECK ("status" IN ('unverified', 'verified', 'paused', 'deleted')),
    CONSTRAINT "consent_identities_method_check" CHECK ("method" IS NULL OR "method" IN ('live_selfie', 'live_reading')),
    -- A verified record always says how and when it was verified.
    CONSTRAINT "consent_identities_verified_check" CHECK ("status" = 'unverified' OR "status" = 'deleted' OR ("verified_at" IS NOT NULL AND "method" IS NOT NULL))
);
CREATE UNIQUE INDEX "consent_identities_user_id_kind_key" ON "consent_identities"("user_id", "kind");
ALTER TABLE "consent_identities" ADD CONSTRAINT "consent_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "consent_grants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_user_id" UUID NOT NULL,
    "grantee_user_id" UUID,
    "grantee_workspace_id" UUID,
    "grantee_org_id" UUID,
    "kinds" TEXT[],
    "purpose" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "revoked_at" TIMESTAMPTZ(6),
    "request_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "consent_grants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consent_grants_status_check" CHECK ("status" IN ('active', 'revoked', 'expired')),
    CONSTRAINT "consent_grants_kinds_check" CHECK (cardinality("kinds") BETWEEN 1 AND 2 AND "kinds" <@ ARRAY['likeness', 'voice']::TEXT[]),
    -- Exactly one grantee: a person, or a workspace (with its organisation).
    CONSTRAINT "consent_grants_grantee_check" CHECK (("grantee_user_id" IS NOT NULL) <> ("grantee_workspace_id" IS NOT NULL) AND ("grantee_workspace_id" IS NULL) = ("grantee_org_id" IS NULL)),
    CONSTRAINT "consent_grants_self_check" CHECK ("grantee_user_id" IS NULL OR "grantee_user_id" <> "owner_user_id"),
    CONSTRAINT "consent_grants_purpose_check" CHECK (length(btrim("purpose")) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX "consent_grants_request_id_key" ON "consent_grants"("request_id");
CREATE INDEX "consent_grants_owner_user_id_status_idx" ON "consent_grants"("owner_user_id", "status");
CREATE INDEX "consent_grants_grantee_user_id_status_idx" ON "consent_grants"("grantee_user_id", "status");
CREATE INDEX "consent_grants_grantee_workspace_id_status_idx" ON "consent_grants"("grantee_workspace_id", "status");
ALTER TABLE "consent_grants" ADD CONSTRAINT "consent_grants_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_grants" ADD CONSTRAINT "consent_grants_grantee_user_id_fkey" FOREIGN KEY ("grantee_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_grants" ADD CONSTRAINT "consent_grants_grantee_workspace_id_grantee_org_id_fkey" FOREIGN KEY ("grantee_workspace_id", "grantee_org_id") REFERENCES "workspaces"("id", "org_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "consent_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "recipient_user_id" UUID,
    "recipient_name" TEXT NOT NULL,
    "recipient_email" CITEXT,
    "kinds" TEXT[],
    "purpose" TEXT NOT NULL,
    "until" TIMESTAMPTZ(6) NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "responded_at" TIMESTAMPTZ(6),
    "context" JSONB NOT NULL DEFAULT '{}',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "consent_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consent_requests_status_check" CHECK ("status" IN ('sent', 'accepted', 'declined', 'expired', 'canceled')),
    CONSTRAINT "consent_requests_kinds_check" CHECK (cardinality("kinds") BETWEEN 1 AND 2 AND "kinds" <@ ARRAY['likeness', 'voice']::TEXT[]),
    CONSTRAINT "consent_requests_purpose_check" CHECK (length(btrim("purpose")) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX "consent_requests_token_hash_key" ON "consent_requests"("token_hash");
CREATE INDEX "consent_requests_workspace_id_created_at_idx" ON "consent_requests"("workspace_id", "created_at");
CREATE INDEX "consent_requests_recipient_user_id_status_idx" ON "consent_requests"("recipient_user_id", "status");
ALTER TABLE "consent_requests" ADD CONSTRAINT "consent_requests_workspace_id_org_id_fkey" FOREIGN KEY ("workspace_id", "org_id") REFERENCES "workspaces"("id", "org_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_requests" ADD CONSTRAINT "consent_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consent_requests" ADD CONSTRAINT "consent_requests_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "consent_uses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "identity_id" UUID NOT NULL,
    "grant_id" UUID,
    "kind" TEXT NOT NULL,
    "org_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "used_by_id" UUID,
    "agent_id" UUID,
    "tool" TEXT NOT NULL,
    "render_id" UUID,
    "asset_id" UUID,
    "output_label" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "consent_uses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consent_uses_kind_check" CHECK ("kind" IN ('likeness', 'voice')),
    CONSTRAINT "consent_uses_tool_check" CHECK ("tool" IN ('voice_lab', 'translate', 'transform', 'generate'))
);
CREATE INDEX "consent_uses_identity_id_created_at_idx" ON "consent_uses"("identity_id", "created_at");
CREATE INDEX "consent_uses_grant_id_idx" ON "consent_uses"("grant_id");
CREATE INDEX "consent_uses_render_id_idx" ON "consent_uses"("render_id");
ALTER TABLE "consent_uses" ADD CONSTRAINT "consent_uses_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "consent_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consent_uses" ADD CONSTRAINT "consent_uses_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "consent_grants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER "consent_uses_append_only" BEFORE UPDATE OR DELETE ON "consent_uses"
  FOR EACH ROW EXECUTE FUNCTION "append_only"();

-- AI-changed outputs (B-23): labelled, and released only once credentials and the watermark are applied.
ALTER TABLE "renders" ADD COLUMN "ai_changed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "credentials" TEXT NOT NULL DEFAULT 'none',
  ADD CONSTRAINT "renders_credentials_check" CHECK ("credentials" IN ('none', 'pending', 'applied'));
ALTER TABLE "media_assets" ADD COLUMN "made_with" TEXT,
  ADD COLUMN "ai_changed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "credentials" TEXT NOT NULL DEFAULT 'none',
  ADD CONSTRAINT "media_assets_credentials_check" CHECK ("credentials" IN ('none', 'pending', 'applied')),
  ADD CONSTRAINT "media_assets_made_with_check" CHECK ("made_with" IS NULL OR "made_with" IN ('voice_lab', 'translate', 'transform', 'generate'));

-- Row-level security with no policies: the browser keys can read and write nothing.
ALTER TABLE "consent_identities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent_uses" ENABLE ROW LEVEL SECURITY;
