-- A translation runs as a run of kind 'translate' (one step per language); the job points to its run.
ALTER TABLE "agent_runs" DROP CONSTRAINT "agent_runs_kind_check";
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_kind_check"
  CHECK (("kind" = 'agent' AND "agent_id" IS NOT NULL)
      OR ("kind" = 'process' AND "asset_id" IS NOT NULL)
      OR ("kind" = 'render' AND "render_id" IS NOT NULL)
      OR ("kind" IN ('edit', 'translate') AND "agent_id" IS NULL));
