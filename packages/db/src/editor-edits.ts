import {
  AI_EDIT_ACTIONS, RUN_DEADLINE_MINUTES, aiEditEstimate, assetIds, cleanupEdit, describeEdit, duration, editorClock, parseTimeline,
  type AiEditAction, type AiStep, type Timeline, type Word,
} from "@nelio/domain";
import type { Db, Tx } from "./client";
import { enqueue, recordActivity, TOPICS } from "./jobs";

/**
 * ED-02 Editor workspace: saving numbered versions and Nelio AI edits shown as previews to accept or undo.
 * Every function takes the workspace, so a project in another workspace is simply "not found".
 */

type Fail = { ok: false; error: string; conflict?: boolean };
type Client = Db | Tx;
const TX = () => ({ timeout: Number(process.env.NELIO_TX_TIMEOUT_MS ?? 20000) });

export const EDITOR_CONFLICT = "This project was saved somewhere else since you opened it. Refresh to load the latest version; your edits stay on this device.";

/** Videos a timeline uses must be in the workspace, not deleted, and processed. */
async function checkAssets(client: Client, workspaceId: string, t: Timeline): Promise<Fail | null> {
  const ids = assetIds(t);
  if (!ids.length) return null;
  const rows = await client.mediaAsset.findMany({ where: { id: { in: ids }, workspaceId, deletedAt: null }, select: { id: true, status: true } });
  if (rows.length !== ids.length) return { ok: false, error: "A video on the timeline was deleted. Remove it and save again." };
  if (rows.some((r) => r.status !== "ready")) return { ok: false, error: "A video on the timeline isn’t ready yet. Try again when it has finished processing." };
  return null;
}

/** Saves a timeline as the next numbered version. Refused if someone saved a newer version meanwhile. */
export async function saveEditorTimeline(
  client: Db,
  args: { workspaceId: string; projectId: string; userId: string; baseVersion: number; timeline: unknown; note?: string | null },
): Promise<{ ok: true; version: number; changed: boolean; savedAt: Date } | Fail> {
  const parsed = parseTimeline(args.timeline);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const t = parsed.timeline;
  const bad = await checkAssets(client, args.workspaceId, t);
  if (bad) return bad;
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM editor_projects WHERE id = ${args.projectId}::uuid FOR UPDATE`;
    const p = await tx.editorProject.findFirst({ where: { id: args.projectId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, version: true, timeline: true, updatedAt: true } });
    if (!p) return { ok: false as const, error: "This project was deleted." };
    if (p.version !== args.baseVersion) return { ok: false as const, error: EDITOR_CONFLICT, conflict: true };
    // Stored JSON comes back with its keys reordered, so compare both after parsing (schema key order).
    const stored = parseTimeline(p.timeline);
    if (stored.ok && JSON.stringify(stored.timeline) === JSON.stringify(t)) return { ok: true as const, version: p.version, changed: false, savedAt: p.updatedAt };
    const version = p.version + 1;
    const now = new Date();
    await tx.editorProject.update({ where: { id: p.id }, data: { timeline: t as object, format: t.format, durationMs: duration(t), version, updatedAt: now } });
    await tx.editorRevision.create({ data: { projectId: p.id, number: version, timeline: t as object, note: args.note?.slice(0, 160) ?? null, createdById: args.userId } });
    return { ok: true as const, version, changed: true, savedAt: now };
  }, TX());
}

/** Transcript words of the given videos (timeline-independent source time) and the first video's language. */
export async function transcriptsFor(client: Client, workspaceId: string, ids: string[]): Promise<{ words: Record<string, Word[]>; language: string }> {
  if (!ids.length) return { words: {}, language: "en" };
  const rows = await client.transcript.findMany({ where: { workspaceId, assetId: { in: ids } }, select: { assetId: true, words: true, language: true } });
  const words: Record<string, Word[]> = {};
  for (const r of rows) words[r.assetId] = (r.words as unknown as Word[]) ?? [];
  return { words, language: rows.find((r) => r.assetId === ids[0])?.language ?? rows[0]?.language ?? "en" };
}

export interface AiEditView {
  id: string;
  action: AiEditAction;
  prompt: string | null;
  status: "queued" | "running" | "preview" | "applied" | "undone" | "failed" | "declined";
  baseVersion: number;
  summary: string | null;
  /** "0:42 → 0:30" once there's a preview. */
  change: string | null;
  steps: AiStep[];
  proposed: Timeline | null;
  estimatedCredits: number;
  actualCredits: number;
}

export function parseSteps(text: string | null): AiStep[] {
  if (!text?.startsWith("[")) return [];
  try { return JSON.parse(text) as AiStep[]; } catch { return []; }
}

type EditRow = { id: string; action: string; prompt: string | null; status: AiEditView["status"]; baseVersion: number; summary: string | null; statusText: string | null; proposed: unknown; estimatedCredits: number; actualCredits: number };
const EDIT_SELECT = { id: true, action: true, prompt: true, status: true, baseVersion: true, summary: true, statusText: true, proposed: true, estimatedCredits: true, actualCredits: true } as const;

export function aiEditView(e: EditRow, base: Timeline | null): AiEditView {
  const proposed = e.proposed ? parseTimeline(e.proposed) : null;
  const p = proposed?.ok ? proposed.timeline : null;
  const d = p && base ? describeEdit(base, p) : null;
  return {
    id: e.id, action: (e.action in AI_EDIT_ACTIONS ? e.action : "ask") as AiEditAction, prompt: e.prompt, status: e.status, baseVersion: e.baseVersion,
    summary: e.summary, change: d ? `${d.from} → ${d.to}` : null, steps: parseSteps(e.statusText), proposed: p, estimatedCredits: e.estimatedCredits, actualCredits: e.actualCredits,
  };
}

/**
 * An edit still marked queued or running whose run already ended (stopped, blocked or timed out, for example by a
 * worker that doesn't know this step yet) is shown as failed, so the editor never waits forever.
 */
async function settleStale(client: Client, e: EditRow | null): Promise<EditRow | null> {
  if (!e || (e.status !== "queued" && e.status !== "running")) return e;
  const row = await client.editorAiEdit.findUnique({ where: { id: e.id }, select: { runId: true } });
  if (!row?.runId) return e;
  const run = await client.agentRun.findUnique({ where: { id: row.runId }, select: { status: true, reasonText: true } });
  if (!run || ["queued", "running", "paused"].includes(run.status)) return e;
  const summary = run.status === "done" ? "Nelio AI couldn’t finish this edit." : `${run.reasonText ?? "Nelio AI couldn’t finish this edit."} Nothing was charged.`.slice(0, 200);
  await client.editorAiEdit.updateMany({ where: { id: e.id, status: { in: ["queued", "running"] } }, data: { status: "failed", summary, actualCredits: 0 } });
  return { ...e, status: "failed", summary, actualCredits: 0 };
}

/** The edit an open editor should show: the newest one still running or waiting to be accepted. */
export async function currentAiEdit(client: Client, workspaceId: string, projectId: string): Promise<EditRow | null> {
  const e = await client.editorAiEdit.findFirst({ where: { workspaceId, projectId, status: { in: ["queued", "running", "preview"] } }, orderBy: { createdAt: "desc" }, select: EDIT_SELECT });
  const settled = await settleStale(client, e);
  return settled?.status === "failed" ? null : settled;
}

export async function getAiEdit(client: Client, workspaceId: string, editId: string): Promise<EditRow | null> {
  return settleStale(client, await client.editorAiEdit.findFirst({ where: { id: editId, workspaceId }, select: EDIT_SELECT }));
}

const ms = (n: number) => editorClock(Math.round(n));

/**
 * Starts a Nelio AI edit on the saved version `baseVersion`. Silences, filler words and Enhance voice are worked
 * out here and come back as a preview at once (no credits). "Ask Nelio AI" queues a worker run that reserves the
 * estimate, settles what was used and refunds the rest; nothing is charged if Nelio AI can't do it.
 */
export async function startAiEdit(
  client: Db,
  args: { orgId: string; workspaceId: string; projectId: string; userId: string; userName: string; action: AiEditAction; prompt?: string | null; baseVersion: number; now?: Date },
): Promise<{ ok: true; editId: string } | Fail> {
  const meta = AI_EDIT_ACTIONS[args.action];
  if (meta.gated) return { ok: false, error: `${meta.label} is coming soon.` };
  const now = args.now ?? new Date();
  const project = await client.editorProject.findFirst({ where: { id: args.projectId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, name: true, version: true, timeline: true } });
  if (!project) return { ok: false, error: "This project was deleted." };
  if (project.version !== args.baseVersion) return { ok: false, error: EDITOR_CONFLICT, conflict: true };
  const parsed = parseTimeline(project.timeline);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const t = parsed.timeline;
  if (args.action !== "enhance_voice" && duration(t) === 0) return { ok: false, error: "Add a video to the timeline first." };
  const busyRow = await client.editorAiEdit.findFirst({ where: { projectId: project.id, status: { in: ["queued", "running"] } }, select: EDIT_SELECT });
  const busy = await settleStale(client, busyRow);
  if (busy && busy.status !== "failed") return { ok: false, error: "Nelio AI is still working on the last edit. Accept or undo it when it’s ready." };

  // Instant edits: worked out from the transcript and settings.
  let instant: { proposed: Timeline | null; summary: string; status: "preview" | "declined" } | null = null;
  if (args.action === "silences" || args.action === "fillers") {
    const { words, language } = await transcriptsFor(client, args.workspaceId, assetIds(t));
    const r = cleanupEdit(t, words, args.action, language);
    const anySpeech = Object.values(words).some((w) => w.length);
    instant = r.cuts
      ? { proposed: r.timeline, status: "preview", summary: args.action === "silences" ? `${r.cuts} pause${r.cuts === 1 ? "" : "s"} cut, saves ${ms(r.savedMs)}.` : `${r.cuts} filler word${r.cuts === 1 ? "" : "s"} cut, saves ${ms(r.savedMs)}.` }
      : { proposed: null, status: "declined", summary: !anySpeech ? "There’s no speech on the timeline, so there’s nothing to cut." : args.action === "silences" ? "No pauses long enough to cut were found." : "No filler words were found." };
  } else if (args.action === "enhance_voice") {
    instant = { proposed: { ...t, enhanceVoice: !t.enhanceVoice }, status: "preview", summary: t.enhanceVoice ? "Voice enhancement off." : "Reduces background noise and evens out loudness when you export." };
  }

  return client.$transaction(async (tx) => {
    // A newer edit replaces a preview nobody accepted.
    await tx.editorAiEdit.updateMany({ where: { projectId: project.id, status: "preview" }, data: { status: "undone" } });
    if (instant) {
      const e = await tx.editorAiEdit.create({
        data: { workspaceId: args.workspaceId, projectId: project.id, action: args.action, status: instant.status, baseVersion: project.version, proposed: (instant.proposed ?? undefined) as object | undefined, summary: instant.summary, createdById: args.userId },
        select: { id: true },
      });
      return { ok: true as const, editId: e.id };
    }
    const estimate = aiEditEstimate(duration(t));
    const steps: AiStep[] = [{ label: "Read your request", state: "active" }];
    const edit = await tx.editorAiEdit.create({
      data: { workspaceId: args.workspaceId, projectId: project.id, action: "ask", prompt: args.prompt?.trim().slice(0, 300) ?? null, status: "queued", baseVersion: project.version, statusText: JSON.stringify(steps), estimatedCredits: estimate, createdById: args.userId },
      select: { id: true },
    });
    const number = (await tx.agentRun.count({ where: { workspaceId: args.workspaceId, kind: "edit" } })) + 1;
    const run = await tx.agentRun.create({
      data: {
        orgId: args.orgId, workspaceId: args.workspaceId, kind: "edit", number, trigger: "manual", estimatedCredits: estimate,
        idempotencyKey: `edit:${edit.id}`, startedByUserId: args.userId, deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
        steps: { create: [{ ordinal: 1, kind: "ai_edit", title: "Nelio AI edit", estimatedCredits: estimate, detail: project.name.slice(0, 120) }] },
      },
      select: { id: true, steps: { select: { id: true } } },
    });
    await tx.editorAiEdit.update({ where: { id: edit.id }, data: { runId: run.id } });
    await recordActivity(tx, { orgId: args.orgId, workspaceId: args.workspaceId, runId: run.id, type: "run.started", status: "queued", title: `Nelio AI edit #${number}`, detail: `${project.name} · by ${args.userName}` });
    const first = run.steps[0];
    if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
    return { ok: true as const, editId: edit.id };
  }, TX());
}

/** Accept edit: the preview becomes the next numbered version ("Nelio AI: …"). */
export async function acceptAiEdit(client: Db, args: { workspaceId: string; editId: string; userId: string }): Promise<{ ok: true; version: number; timeline: Timeline } | Fail> {
  return client.$transaction(async (tx) => {
    const e = await tx.editorAiEdit.findFirst({ where: { id: args.editId, workspaceId: args.workspaceId }, select: { id: true, projectId: true, status: true, baseVersion: true, proposed: true, summary: true, action: true } });
    if (!e || e.status !== "preview" || !e.proposed) return { ok: false as const, error: "This preview isn’t available any more." };
    await tx.$queryRaw`SELECT id FROM editor_projects WHERE id = ${e.projectId}::uuid FOR UPDATE`;
    const p = await tx.editorProject.findFirst({ where: { id: e.projectId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, version: true } });
    if (!p) return { ok: false as const, error: "This project was deleted." };
    if (p.version !== e.baseVersion) {
      await tx.editorAiEdit.update({ where: { id: e.id }, data: { status: "undone" } });
      return { ok: false as const, error: "The project changed after Nelio AI started, so this preview can’t be applied. Run it again on the latest version.", conflict: true };
    }
    const parsed = parseTimeline(e.proposed);
    if (!parsed.ok) return { ok: false as const, error: parsed.error };
    const version = p.version + 1;
    const label = AI_EDIT_ACTIONS[(e.action in AI_EDIT_ACTIONS ? e.action : "ask") as AiEditAction].label;
    await tx.editorProject.update({ where: { id: p.id }, data: { timeline: parsed.timeline as object, format: parsed.timeline.format, durationMs: duration(parsed.timeline), version } });
    await tx.editorRevision.create({ data: { projectId: p.id, number: version, timeline: parsed.timeline as object, note: `Nelio AI: ${e.action === "ask" ? (e.summary ?? label) : label}`.slice(0, 160), createdById: args.userId } });
    await tx.editorAiEdit.update({ where: { id: e.id }, data: { status: "applied" } });
    return { ok: true as const, version, timeline: parsed.timeline };
  }, TX());
}

/** Undo: the preview is dropped and the project stays as it was. */
export async function undoAiEdit(client: Db, args: { workspaceId: string; editId: string }): Promise<{ ok: true } | Fail> {
  const r = await client.editorAiEdit.updateMany({ where: { id: args.editId, workspaceId: args.workspaceId, status: { in: ["preview", "declined", "failed"] } }, data: { status: "undone" } });
  return r.count ? { ok: true } : { ok: false, error: "This preview isn’t available any more." };
}
