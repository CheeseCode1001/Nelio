-- CreateEnum
CREATE TYPE "ai_edit_status" AS ENUM ('queued', 'running', 'preview', 'applied', 'undone', 'failed', 'declined');

-- AlterEnum
ALTER TYPE "run_kind" ADD VALUE 'edit';

-- AlterTable
ALTER TABLE "renders" ADD COLUMN     "editor_project_id" UUID,
ALTER COLUMN "project_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "editor_projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT '9:16',
    "timeline" JSONB NOT NULL,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "cover_asset_id" UUID,
    "origin" TEXT NOT NULL DEFAULT 'blank',
    "template_key" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "editor_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editor_revisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "timeline" JSONB NOT NULL,
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "editor_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editor_ai_edits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "prompt" TEXT,
    "status" "ai_edit_status" NOT NULL DEFAULT 'queued',
    "base_version" INTEGER NOT NULL,
    "proposed" JSONB,
    "summary" TEXT,
    "status_text" TEXT,
    "estimated_credits" INTEGER NOT NULL DEFAULT 0,
    "actual_credits" INTEGER NOT NULL DEFAULT 0,
    "run_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "editor_ai_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "editor_projects_workspace_id_updated_at_idx" ON "editor_projects"("workspace_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "editor_projects_id_workspace_id_key" ON "editor_projects"("id", "workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "editor_revisions_project_id_number_key" ON "editor_revisions"("project_id", "number");

-- CreateIndex
CREATE INDEX "editor_ai_edits_project_id_created_at_idx" ON "editor_ai_edits"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "renders_editor_project_id_idx" ON "renders"("editor_project_id");

-- AddForeignKey
ALTER TABLE "renders" ADD CONSTRAINT "renders_editor_project_id_workspace_id_fkey" FOREIGN KEY ("editor_project_id", "workspace_id") REFERENCES "editor_projects"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editor_projects" ADD CONSTRAINT "editor_projects_workspace_id_org_id_fkey" FOREIGN KEY ("workspace_id", "org_id") REFERENCES "workspaces"("id", "org_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editor_revisions" ADD CONSTRAINT "editor_revisions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "editor_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editor_ai_edits" ADD CONSTRAINT "editor_ai_edits_project_id_workspace_id_fkey" FOREIGN KEY ("project_id", "workspace_id") REFERENCES "editor_projects"("id", "workspace_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A render belongs to a Clipping Studio project or an Editor project, never both (D-4S-3).
ALTER TABLE "renders" ADD CONSTRAINT "renders_one_project_check" CHECK (("project_id" IS NULL) <> ("editor_project_id" IS NULL));

-- Row-level security: the app reaches these tables only through the server (service role), like every other table.
ALTER TABLE "editor_projects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "editor_revisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "editor_ai_edits" ENABLE ROW LEVEL SECURITY;
