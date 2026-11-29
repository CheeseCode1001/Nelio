-- Milestone 4S slice 5: Translate subtitles (TR-01 to TR-04).
ALTER TYPE "run_kind" ADD VALUE 'translate';

CREATE TABLE "translation_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "source_language" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'subtitles',
    "run_id" UUID,
    "estimated_credits" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    CONSTRAINT "translation_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "translation_jobs_run_id_key" ON "translation_jobs"("run_id");
CREATE UNIQUE INDEX "translation_jobs_id_workspace_id_key" ON "translation_jobs"("id", "workspace_id");
CREATE INDEX "translation_jobs_workspace_id_created_at_idx" ON "translation_jobs"("workspace_id", "created_at");
ALTER TABLE "translation_jobs" ADD CONSTRAINT "translation_jobs_workspace_id_org_id_fkey" FOREIGN KEY ("workspace_id", "org_id") REFERENCES "workspaces"("id", "org_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "translation_tracks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "status_text" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "step_id" UUID,
    "editor_project_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "translation_tracks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "translation_tracks_step_id_key" ON "translation_tracks"("step_id");
CREATE UNIQUE INDEX "translation_tracks_job_id_language_key" ON "translation_tracks"("job_id", "language");
ALTER TABLE "translation_tracks" ADD CONSTRAINT "translation_tracks_job_id_workspace_id_fkey" FOREIGN KEY ("job_id", "workspace_id") REFERENCES "translation_jobs"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "glossary_terms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "term" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'keep',
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "glossary_terms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "glossary_terms_workspace_id_term_key" ON "glossary_terms"("workspace_id", "term");
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_workspace_id_org_id_fkey" FOREIGN KEY ("workspace_id", "org_id") REFERENCES "workspaces"("id", "org_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_mode_check" CHECK ("mode" IN ('keep', 'fixed'));

-- Row-level security with no policies: the browser keys can read and write nothing.
ALTER TABLE "translation_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "translation_tracks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "glossary_terms" ENABLE ROW LEVEL SECURITY;
