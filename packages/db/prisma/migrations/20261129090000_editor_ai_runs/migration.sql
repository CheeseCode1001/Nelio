-- Milestone 4S slice 3: a Nelio AI edit (ED-02) runs as a run of kind 'edit'. The edit row points to its run
-- (editor_ai_edits.run_id), so the run itself names no asset, render or agent.
ALTER TABLE "agent_runs" DROP CONSTRAINT "agent_runs_kind_check";
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_kind_check"
  CHECK (("kind" = 'agent' AND "agent_id" IS NOT NULL)
      OR ("kind" = 'process' AND "asset_id" IS NOT NULL)
      OR ("kind" = 'render' AND "render_id" IS NOT NULL)
      OR ("kind" = 'edit' AND "agent_id" IS NULL));
-- One edit per run, and the worker finds the edit by its run.
CREATE UNIQUE INDEX "editor_ai_edits_run_id_key" ON "editor_ai_edits"("run_id");
