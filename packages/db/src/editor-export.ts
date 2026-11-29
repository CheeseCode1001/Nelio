import { RUN_DEADLINE_MINUTES, assetIds, duration, editorExportEstimate, exportsLeft, parseTimeline, storageStatus, type ExportSettings, type PlanId } from "@nelio/domain";
import type { Db, Tx } from "./client";
import { orgStorageBytes } from "./editor";
import { enqueue, recordActivity, TOPICS } from "./jobs";
import { licenseForAsset } from "./licensing";

/**
 * ED-03 Export: an Editor export is a row in `renders` with `editor_project_id` (D-4S-3), rendered by the
 * worker's `render_edit` step, so Exports, credits, refunds and cancelling work as for clips.
 */

type Fail = { ok: false; error: string; conflict?: boolean };

/** Everything that would stop an export, in the order a person should fix them. */
export async function editorExportBlock(client: Db | Tx, args: { orgId: string; workspaceId: string; projectId: string }): Promise<Fail | null> {
  const p = await client.editorProject.findFirst({ where: { id: args.projectId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, timeline: true } });
  if (!p) return { ok: false, error: "This project was deleted." };
  const t = parseTimeline(p.timeline);
  if (!t.ok) return { ok: false, error: t.error };
  if (duration(t.timeline) < 500) return { ok: false, error: "Add a video to the timeline before exporting." };
  const ids = assetIds(t.timeline);
  const assets = await client.mediaAsset.findMany({ where: { id: { in: ids }, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, status: true, filename: true } });
  if (assets.length !== ids.length) return { ok: false, error: "A clip’s source file is missing. Remove it from the timeline and export again." };
  const notReady = assets.find((a) => a.status !== "ready");
  if (notReady) return { ok: false, error: `${notReady.filename} isn’t ready yet.` };
  for (const id of ids) {
    const lic = await licenseForAsset(client as Db, id, { action: "render" });
    if (lic && !lic.check.ok) return { ok: false, error: lic.check.message };
  }
  const org = await client.organization.findUniqueOrThrow({ where: { id: args.orgId }, select: { plan: true } });
  // Storage full pauses Editor exports (D-4S-5).
  const storage = storageStatus(org.plan as PlanId, await orgStorageBytes(client as Db, args.orgId));
  if (storage.level === "full") return { ok: false, error: `Storage full · ${storage.label}. Delete videos or exports you don’t need, then export again.` };
  const used = await client.render.count({ where: { orgId: args.orgId, status: { notIn: ["failed", "canceled"] } } });
  const left = exportsLeft(org.plan as PlanId, used);
  if (left !== null && left < 1) return { ok: false, error: "You’ve used both trial exports. Choose a plan to export more; your edits are saved." };
  return null;
}

/**
 * Queues an export of the saved version: a Render row and a one-step run (kind "render", step "render_edit")
 * through the outbox. Safe to retry: one export per version and settings.
 */
export async function startEditorRender(
  tx: Tx,
  args: { projectId: string; userId: string; userName: string; settings: ExportSettings; baseVersion: number; now?: Date },
): Promise<{ ok: true; renderId: string; existing: boolean } | Fail> {
  const now = args.now ?? new Date();
  await tx.$queryRaw`SELECT id FROM editor_projects WHERE id = ${args.projectId}::uuid FOR UPDATE`;
  const p = await tx.editorProject.findUniqueOrThrow({ where: { id: args.projectId }, select: { id: true, orgId: true, workspaceId: true, name: true, version: true, timeline: true } });
  if (p.version !== args.baseVersion) return { ok: false, error: "This project was saved somewhere else since you opened it. Refresh, then export.", conflict: true };
  const t = parseTimeline(p.timeline);
  if (!t.ok) return { ok: false, error: t.error };
  const s = args.settings;
  const key = `render-edit:${p.id}:${p.version}:${s.format}:${s.resolution}:${s.burnCaptions ? 1 : 0}`;
  const existing = await tx.agentRun.findUnique({ where: { idempotencyKey: key }, select: { renderId: true, status: true } });
  if (existing?.renderId && !["failed", "canceled", "blocked"].includes(existing.status)) return { ok: true, renderId: existing.renderId, existing: true };
  const busy = await tx.render.findFirst({ where: { editorProjectId: p.id, status: { in: ["queued", "rendering"] } }, select: { id: true } });
  if (busy) return { ok: false, error: "This project is already exporting. You’ll be notified when it’s ready." };
  const estimate = editorExportEstimate(duration(t.timeline));
  const number = (await tx.render.count({ where: { workspaceId: p.workspaceId } })) + 1;
  const render = await tx.render.create({
    data: {
      orgId: p.orgId, workspaceId: p.workspaceId, editorProjectId: p.id, revision: p.version, settings: s as object,
      hook: t.timeline.hook, captionStyle: t.timeline.captions.style, format: s.format, resolution: s.resolution,
      estimatedCredits: estimate, createdById: args.userId,
    },
    select: { id: true },
  });
  const run = await tx.agentRun.create({
    data: {
      orgId: p.orgId, workspaceId: p.workspaceId, kind: "render", renderId: render.id, number, trigger: "manual",
      estimatedCredits: estimate, idempotencyKey: existing ? `${key}:${now.getTime()}` : key, startedByUserId: args.userId,
      deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
      steps: { create: [{ ordinal: 1, kind: "render_edit", title: "Export video", estimatedCredits: estimate, detail: `${s.format} · ${s.resolution}` }] },
    },
    select: { id: true, steps: { select: { id: true } } },
  });
  await tx.render.update({ where: { id: render.id }, data: { runId: run.id } });
  await recordActivity(tx, { orgId: p.orgId, workspaceId: p.workspaceId, runId: run.id, type: "run.started", status: "queued", title: `Render #${number}`, detail: `${p.name} · by ${args.userName}` });
  const first = run.steps[0];
  if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
  return { ok: true, renderId: render.id, existing: false };
}

export interface EditorRenderView {
  id: string;
  status: "queued" | "rendering" | "ready" | "failed" | "canceled";
  resolution: string;
  format: string;
  estimatedCredits: number;
  actualCredits: number;
  /** 0–100 while rendering. */
  progress: number | null;
  reason: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export async function editorRenderView(client: Db, workspaceId: string, where: { id?: string; projectId?: string }): Promise<EditorRenderView | null> {
  const r = await client.render.findFirst({
    where: { workspaceId, ...(where.id ? { id: where.id } : {}), ...(where.projectId ? { editorProjectId: where.projectId } : { editorProjectId: { not: null } }) },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, resolution: true, format: true, estimatedCredits: true, actualCredits: true, statusText: true, runId: true, createdAt: true, updatedAt: true },
  });
  if (!r) return null;
  const step = r.status === "rendering" && r.runId ? await client.runStep.findFirst({ where: { runId: r.runId }, select: { detail: true } }) : null;
  const pct = step?.detail ? /(\d+)%/.exec(step.detail)?.[1] : undefined;
  return {
    id: r.id, status: r.status, resolution: r.resolution, format: r.format, estimatedCredits: r.estimatedCredits, actualCredits: r.actualCredits,
    progress: r.status === "rendering" ? Number(pct ?? 0) : null, reason: r.statusText, createdAt: r.createdAt.toISOString(),
    finishedAt: r.status === "ready" || r.status === "failed" ? r.updatedAt.toISOString() : null,
  };
}
