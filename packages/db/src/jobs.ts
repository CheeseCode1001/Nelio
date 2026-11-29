import {
  CLIP_RUN_ESTIMATE, CLIP_RUN_STEPS, RUN_DEADLINE_MINUTES, nextRunAfter, weekStartFor, committedCredits,
  type AgentSchedule,
} from "@nelio/domain";
import type { Db, Tx } from "./client";
import type { Prisma } from "./generated/client";

type Client = Db | Tx;

/**
 * Queue topics. The web app never talks to Redis: it writes an outbox row in the same transaction as the
 * change, and the worker's dispatcher moves it onto the queue. Each topic maps to one queue.
 */
export const TOPICS = {
  stepRun: "step.run",
  notifyDeliver: "notify.deliver",
} as const;
export type Topic = (typeof TOPICS)[keyof typeof TOPICS];
export const QUEUE_FOR_TOPIC: Record<Topic, "agent-steps" | "notify"> = {
  "step.run": "agent-steps",
  "notify.deliver": "notify",
};
export interface TopicPayload {
  "step.run": { stepId: string };
  "notify.deliver": { notificationId: string };
}

/** Adds work to the outbox. The same dedupe key is queued once, however many times this is called. */
export async function enqueue<T extends Topic>(tx: Client, topic: T, payload: TopicPayload[T], dedupeKey: string, availableAt?: Date): Promise<void> {
  await tx.outboxEvent.createMany({
    data: [{ topic, payload: payload as unknown as Prisma.InputJsonValue, dedupeKey, availableAt: availableAt ?? new Date() }],
    skipDuplicates: true,
  });
}

export interface ActivityInput {
  orgId: string;
  workspaceId: string;
  agentId?: string | null;
  runId?: string | null;
  stepId?: string | null;
  type: string;
  status?: Prisma.ActivityEventCreateManyInput["status"];
  title: string;
  detail?: string | null;
}

/** Appends to the activity feed; the database pushes it to the workspace's live channel. */
export async function recordActivity(tx: Client, a: ActivityInput): Promise<void> {
  await tx.activityEvent.create({ data: { ...a, agentId: a.agentId ?? null, runId: a.runId ?? null, stepId: a.stepId ?? null, detail: a.detail ?? null } });
}

export type StartRunResult =
  | { ok: true; runId: string; number: number; existing: boolean }
  | { ok: false; reason: "agent_not_found" | "agent_not_active" | "workspace_paused"; text: string };

/**
 * Starts a run of an agent: numbers it, writes its steps and queues the first one. Safe to retry: the same
 * idempotency key returns the run already created. Must be called inside a transaction.
 */
export async function startRun(tx: Tx, args: { agentId: string; workspaceId: string; trigger: "schedule" | "manual" | "strategist"; idempotencyKey: string; userId?: string | null; now?: Date }): Promise<StartRunResult> {
  const now = args.now ?? new Date();
  const existing = await tx.agentRun.findUnique({ where: { idempotencyKey: args.idempotencyKey }, select: { id: true, number: true } });
  if (existing) return { ok: true, runId: existing.id, number: existing.number, existing: true };

  const agent = await tx.agent.findFirst({
    where: { id: args.agentId, workspaceId: args.workspaceId },
    select: { id: true, orgId: true, workspaceId: true, name: true, state: true, workspace: { select: { pausedAt: true } } },
  });
  if (!agent) return { ok: false, reason: "agent_not_found", text: "This agent doesn’t exist." };
  if (agent.workspace.pausedAt) return { ok: false, reason: "workspace_paused", text: "Everything in this workspace is paused." };
  if (agent.state !== "active") return { ok: false, reason: "agent_not_active", text: `${agent.name} isn’t active.` };

  // Row lock on the agent serialises run numbering.
  const { runCount } = await tx.agent.update({ where: { id: agent.id }, data: { runCount: { increment: 1 } }, select: { runCount: true } });
  const run = await tx.agentRun.create({
    data: {
      orgId: agent.orgId, workspaceId: agent.workspaceId, agentId: agent.id, number: runCount, trigger: args.trigger,
      estimatedCredits: CLIP_RUN_ESTIMATE, idempotencyKey: args.idempotencyKey, startedByUserId: args.userId ?? null,
      deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
      steps: { create: CLIP_RUN_STEPS.map((s, i) => ({ ordinal: i + 1, kind: s.kind, title: s.title, estimatedCredits: s.estimate })) },
    },
    select: { id: true, number: true, steps: { where: { ordinal: 1 }, select: { id: true } } },
  });
  const by = args.trigger === "schedule" ? "triggered by schedule" : args.trigger === "manual" ? "started by hand" : "started by Nelio AI";
  await recordActivity(tx, { orgId: agent.orgId, workspaceId: agent.workspaceId, agentId: agent.id, runId: run.id, type: "run.started", status: "queued", title: `${agent.name} · run #${run.number}`, detail: by });
  const first = run.steps[0];
  if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
  return { ok: true, runId: run.id, number: run.number, existing: false };
}

/** Credits this agent has committed in the budget week containing `at`. */
export async function weekCommitted(client: Client, agentId: string, at: Date, timeZone: string): Promise<number> {
  const weekStart = new Date(`${weekStartFor(at, timeZone)}T00:00:00Z`);
  const rows = await client.agentSpend.findMany({ where: { agentId, weekStart }, select: { stepId: true, attempt: true, kind: true, credits: true } });
  return committedCredits(rows);
}

/** Recomputes when an agent next runs from its schedule (null when it has none or is not active). */
export async function refreshNextRun(tx: Client, agentId: string, now = new Date()): Promise<Date | null> {
  const a = await tx.agent.findUnique({ where: { id: agentId }, select: { state: true, schedule: true, workspace: { select: { timezone: true, pausedAt: true } } } });
  if (!a) return null;
  const next = a.state === "active" && !a.workspace.pausedAt && a.schedule
    ? nextRunAfter(a.schedule as unknown as AgentSchedule, now, a.workspace.timezone)
    : null;
  await tx.agent.update({ where: { id: agentId }, data: { nextRunAt: next } });
  return next;
}

// ------------------------------------------------------------------ Emergency pause (SY-09, journey J-12)

export interface PauseSummary { agents: number; queuedSteps: number; runningSteps: number }

/** What "Pause all" would stop, for the confirmation dialog. */
export async function pauseSummary(client: Client, workspaceId: string): Promise<PauseSummary> {
  const [agents, queuedSteps, runningSteps] = await Promise.all([
    client.agent.count({ where: { workspaceId, state: "active" } }),
    client.runStep.count({ where: { workspaceId, status: "queued", run: { status: { in: ["queued", "running"] } } } }),
    client.runStep.count({ where: { workspaceId, status: "running" } }),
  ]);
  return { agents, queuedSteps, runningSteps };
}

/**
 * Stops everything in a workspace now. Queued work is held (not deleted); a step already running finishes or
 * stops safely and nothing new starts. Published posts are not affected. Idempotent.
 */
export async function pauseWorkspace(tx: Tx, args: { workspaceId: string; userId: string; now?: Date }): Promise<{ changed: boolean }> {
  const now = args.now ?? new Date();
  const ws = await tx.workspace.findUnique({ where: { id: args.workspaceId }, select: { id: true, orgId: true, pausedAt: true } });
  if (!ws || ws.pausedAt) return { changed: false };
  await tx.workspace.update({ where: { id: ws.id }, data: { pausedAt: now, pausedByUserId: args.userId } });
  await tx.agent.updateMany({ where: { workspaceId: ws.id }, data: { nextRunAt: null } });
  await tx.runStep.updateMany({ where: { workspaceId: ws.id, status: "queued" }, data: { status: "paused" } });
  // Blocked runs keep their reason (budget, no videos...); only runs that would make progress are held.
  await tx.agentRun.updateMany({ where: { workspaceId: ws.id, status: { in: ["queued", "running"] } }, data: { status: "paused" } });
  await recordActivity(tx, { orgId: ws.orgId, workspaceId: ws.id, type: "workspace.paused", status: "paused", title: "Everything paused", detail: "Nothing new will start until you resume." });
  await tx.auditEvent.create({ data: { orgId: ws.orgId, workspaceId: ws.id, actorUserId: args.userId, action: "workspace.pause_all" } });
  return { changed: true };
}

export interface ResumeCheck { agentId: string; name: string; budgetOk: boolean; willResume: boolean; note: string }

/** "Before restarting, we re-check every agent's budget and licenses" (PauseConfirm-Resume). */
export async function resumeChecks(client: Client, workspaceId: string, now = new Date()): Promise<ResumeCheck[]> {
  const ws = await client.workspace.findUnique({ where: { id: workspaceId }, select: { timezone: true } });
  if (!ws) return [];
  const agents = await client.agent.findMany({ where: { workspaceId, state: { in: ["active", "budget_reached"] } }, select: { id: true, name: true, state: true, weeklyBudget: true }, orderBy: { name: "asc" } });
  const out: ResumeCheck[] = [];
  for (const a of agents) {
    const used = await weekCommitted(client, a.id, now, ws.timezone);
    // "Budget reached" holds until the week resets (resetBudgetWeeks), even if a little budget is left:
    // the step that stopped it did not fit.
    const budgetOk = a.state !== "budget_reached" && used < a.weeklyBudget;
    // Licence checks join here when licensing ships (MS 5); until then there are no licensed sources to check.
    out.push({ agentId: a.id, name: a.name, budgetOk, willResume: budgetOk, note: budgetOk ? "Budget OK · license OK" : "Weekly budget reached" });
  }
  return out;
}

/**
 * Monday 00:00 in each workspace's time zone: agents stopped for "budget reached" in an earlier week become
 * active again and get their next run time. Safe to call often.
 */
export async function resetBudgetWeeks(client: Db, now = new Date()): Promise<number> {
  const held = await client.agent.findMany({
    where: { state: "budget_reached", workspace: { deletedAt: null } },
    select: { id: true, name: true, orgId: true, workspaceId: true, workspace: { select: { timezone: true, pausedAt: true } } },
    take: 200,
  });
  let reset = 0;
  for (const a of held) {
    const thisWeek = new Date(`${weekStartFor(now, a.workspace.timezone)}T00:00:00Z`);
    const spentThisWeek = await client.agentSpend.count({ where: { agentId: a.id, weekStart: thisWeek } });
    if (spentThisWeek > 0) continue;
    const lastBlock = await client.activityEvent.findFirst({ where: { agentId: a.id, type: "step.blocked" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (lastBlock && weekStartFor(lastBlock.createdAt, a.workspace.timezone) === weekStartFor(now, a.workspace.timezone)) continue;
    await client.$transaction(async (tx) => {
      await tx.agent.update({ where: { id: a.id }, data: { state: "active" } });
      if (!a.workspace.pausedAt) await refreshNextRun(tx, a.id, now);
      await recordActivity(tx, { orgId: a.orgId, workspaceId: a.workspaceId, agentId: a.id, type: "agent.budget_reset", status: "running", title: `${a.name} is active again`, detail: "A new budget week started." });
    });
    reset++;
  }
  return reset;
}

/**
 * Puts held (paused) steps back on the queue. Steps run in order, so only the first held step of each run is
 * queued as a job; the rest wait as "queued" and start when the step before them finishes.
 */
export async function requeueHeld(tx: Tx, held: { id: string; runId: string }[], now = new Date()): Promise<void> {
  const firstByRun = new Map<string, string>();
  for (const s of held) if (!firstByRun.has(s.runId)) firstByRun.set(s.runId, s.id);
  for (const s of held) await tx.runStep.update({ where: { id: s.id }, data: { status: "queued" } });
  for (const [runId, stepId] of firstByRun) {
    await tx.agentRun.update({ where: { id: runId }, data: { status: "queued" } });
    await enqueue(tx, TOPICS.stepRun, { stepId }, `step:${stepId}:resume:${now.getTime()}`);
  }
}

/** Resumes a paused workspace. Agents over budget stay paused; held work is re-queued. */
export async function resumeWorkspace(tx: Tx, args: { workspaceId: string; userId: string; now?: Date }): Promise<{ changed: boolean; checks: ResumeCheck[] }> {
  const now = args.now ?? new Date();
  const ws = await tx.workspace.findUnique({ where: { id: args.workspaceId }, select: { id: true, orgId: true, pausedAt: true } });
  if (!ws || !ws.pausedAt) return { changed: false, checks: [] };
  const checks = await resumeChecks(tx, ws.id, now);
  await tx.workspace.update({ where: { id: ws.id }, data: { pausedAt: null, pausedByUserId: null } });
  for (const c of checks) {
    if (!c.willResume) await tx.agent.update({ where: { id: c.agentId }, data: { state: "budget_reached" } });
  }
  const stoppedAgents = new Set(checks.filter((c) => !c.willResume).map((c) => c.agentId));
  const held = await tx.runStep.findMany({ where: { workspaceId: ws.id, status: "paused" }, orderBy: { ordinal: "asc" }, select: { id: true, runId: true, run: { select: { agentId: true } } } });
  await requeueHeld(tx, held.filter((s) => !s.run.agentId || !stoppedAgents.has(s.run.agentId)), now);
  const agents = await tx.agent.findMany({ where: { workspaceId: ws.id, state: "active" }, select: { id: true } });
  for (const a of agents) await refreshNextRun(tx, a.id, now);
  await recordActivity(tx, { orgId: ws.orgId, workspaceId: ws.id, type: "workspace.resumed", status: "running", title: "Resumed", detail: `${checks.filter((c) => c.willResume).length} of ${checks.length} agents resumed` });
  await tx.auditEvent.create({ data: { orgId: ws.orgId, workspaceId: ws.id, actorUserId: args.userId, action: "workspace.resume_all", metadata: { checks: checks.map((c) => ({ agentId: c.agentId, willResume: c.willResume })) } } });
  return { changed: true, checks };
}

// ------------------------------------------------------------------ Notifications (NT-01)

type Category = Prisma.NotificationCreateManyInput["category"];

/** Channels on by default per category; a person's saved preferences override these. */
export const DEFAULT_CHANNELS: Record<Category, { inApp: boolean; email: boolean; push: boolean }> = {
  approvals: { inApp: true, email: true, push: true },
  publishing: { inApp: true, email: true, push: true },
  licenses: { inApp: true, email: true, push: true },
  billing: { inApp: true, email: true, push: false },
  security: { inApp: true, email: true, push: true },
  agents: { inApp: true, email: false, push: false },
};

/** Creates a notification once per (person, dedupe key) and queues its email / push deliveries. */
export async function notify(tx: Tx, n: { userId: string; category: Category; title: string; body?: string; href?: string; dedupeKey: string; orgId?: string; workspaceId?: string }): Promise<{ created: boolean }> {
  const prefs = await tx.notificationPreference.findUnique({ where: { userId_category: { userId: n.userId, category: n.category } } });
  const ch = prefs ?? DEFAULT_CHANNELS[n.category];
  const created = await tx.notification.createManyAndReturn({
    data: [{ userId: n.userId, category: n.category, title: n.title, body: n.body ?? null, href: n.href ?? null, dedupeKey: n.dedupeKey, orgId: n.orgId ?? null, workspaceId: n.workspaceId ?? null }],
    skipDuplicates: true,
    select: { id: true },
  });
  const row = created[0];
  if (!row) return { created: false };
  const channels = (["email", "push"] as const).filter((c) => ch[c]);
  if (channels.length) {
    await tx.notificationDelivery.createMany({ data: channels.map((channel) => ({ notificationId: row.id, channel })) });
    await enqueue(tx, TOPICS.notifyDeliver, { notificationId: row.id }, `notify:${row.id}`);
  }
  return { created: true };
}

/** Everyone who should hear about agent work in a workspace: its managers plus the org's owners and admins. */
export async function workspaceWatchers(client: Client, workspaceId: string): Promise<string[]> {
  const ws = await client.workspace.findUnique({
    where: { id: workspaceId },
    select: { orgId: true, memberships: { where: { role: "manager" }, select: { userId: true } } },
  });
  if (!ws) return [];
  const org = await client.organizationMembership.findMany({ where: { orgId: ws.orgId }, select: { userId: true } });
  return [...new Set([...ws.memberships.map((m) => m.userId), ...org.map((m) => m.userId)])];
}

// ------------------------------------------------------------------ Processing an uploaded video (CL-02 → CL-03)

/** The processing run's steps, as the ClippingStudio-Processing board lists them. */
export const PROCESS_STEPS = [
  { kind: "check_file", title: "Upload & check file" },
  { kind: "transcribe", title: "Transcribe" },
  { kind: "detect_scenes", title: "Detect scenes" },
  { kind: "rank_moments", title: "Rank moments" },
  { kind: "build_previews", title: "Build previews" },
] as const;

/**
 * Starts processing an uploaded video: one run with five steps, the first queued through the outbox.
 * The estimate was shown and confirmed before upload. Safe to retry (one processing run per upload).
 */
export async function startProcessingRun(tx: Tx, args: { assetId: string; userId: string; split: Record<(typeof PROCESS_STEPS)[number]["kind"], number>; now?: Date }): Promise<{ runId: string; existing: boolean }> {
  const now = args.now ?? new Date();
  const asset = await tx.mediaAsset.findUniqueOrThrow({ where: { id: args.assetId }, select: { id: true, orgId: true, workspaceId: true, filename: true, quality: true } });
  const key = `process:${asset.id}`;
  const existing = await tx.agentRun.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
  if (existing) return { runId: existing.id, existing: true };
  const total = Object.values(args.split).reduce((a, b) => a + b, 0);
  const qualityLabel = asset.quality === "high" ? "High quality" : asset.quality === "fast" ? "Fast quality" : "Balanced quality";
  const run = await tx.agentRun.create({
    data: {
      orgId: asset.orgId, workspaceId: asset.workspaceId, kind: "process", assetId: asset.id, number: 1, trigger: "manual",
      estimatedCredits: total, idempotencyKey: key, startedByUserId: args.userId,
      deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
      steps: { create: PROCESS_STEPS.map((s, i) => ({ ordinal: i + 1, kind: s.kind, title: s.title, estimatedCredits: args.split[s.kind], detail: s.kind === "transcribe" ? qualityLabel : s.kind === "rank_moments" ? "Nelio AI" : null })) },
    },
    select: { id: true, steps: { where: { ordinal: 1 }, select: { id: true } } },
  });
  await tx.mediaAsset.update({ where: { id: asset.id }, data: { status: "processing", statusText: null } });
  await recordActivity(tx, { orgId: asset.orgId, workspaceId: asset.workspaceId, runId: run.id, type: "run.started", status: "queued", title: `Processing ${asset.filename}`, detail: "started by hand" });
  const first = run.steps[0];
  if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
  return { runId: run.id, existing: false };
}


/**
 * Queues a render of one saved clip version: a Render row plus a one-step run (kind "render"), queued through
 * the outbox. Safe to retry: one render per project version.
 */
export async function startRenderRun(tx: Tx, args: { projectId: string; userId: string; estimate: number; resolution?: string; label?: string | null; settings?: object | null; key?: string; now?: Date }): Promise<{ renderId: string; runId: string; existing: boolean }> {
  const now = args.now ?? new Date();
  const project = await tx.clipProject.findUniqueOrThrow({ where: { id: args.projectId }, select: { id: true, orgId: true, workspaceId: true, name: true, version: true, hook: true, captionStyle: true, format: true } });
  const key = args.key ?? `render:${project.id}:${project.version}:${args.label ?? ""}`;
  const existing = await tx.agentRun.findUnique({ where: { idempotencyKey: key }, select: { id: true, renderId: true } });
  if (existing?.renderId) return { renderId: existing.renderId, runId: existing.id, existing: true };
  const number = (await tx.render.count({ where: { workspaceId: project.workspaceId } })) + 1;
  const render = await tx.render.create({
    data: {
      orgId: project.orgId, workspaceId: project.workspaceId, projectId: project.id, revision: project.version, label: args.label ?? null,
      settings: args.settings ?? undefined,
      hook: project.hook, captionStyle: project.captionStyle, format: project.format, resolution: args.resolution ?? "1080p",
      estimatedCredits: args.estimate, createdById: args.userId,
    },
    select: { id: true },
  });
  const run = await tx.agentRun.create({
    data: {
      orgId: project.orgId, workspaceId: project.workspaceId, kind: "render", renderId: render.id, number, trigger: "manual",
      estimatedCredits: args.estimate, idempotencyKey: key, startedByUserId: args.userId,
      deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
      steps: { create: [{ ordinal: 1, kind: "render_clip", title: "Render clip", estimatedCredits: args.estimate, detail: `${project.format} · ${args.resolution ?? "1080p"}` }] },
    },
    select: { id: true, steps: { select: { id: true } } },
  });
  await tx.render.update({ where: { id: render.id }, data: { runId: run.id } });
  await recordActivity(tx, { orgId: project.orgId, workspaceId: project.workspaceId, runId: run.id, type: "run.started", status: "queued", title: `Render #${number}`, detail: project.name });
  const first = run.steps[0];
  if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
  return { renderId: render.id, runId: run.id, existing: false };
}

/**
 * Cancels a queued or running render. Nothing is charged: a reservation already made is released in full.
 * A render that is already finishing keeps running in the worker but its result is discarded.
 */
export async function cancelRenderRun(tx: Tx, args: { renderId: string; workspaceId: string; byUserName: string; now?: Date }): Promise<boolean> {
  const now = args.now ?? new Date();
  const render = await tx.render.findFirst({ where: { id: args.renderId, workspaceId: args.workspaceId, status: { in: ["queued", "rendering"] } }, select: { id: true, orgId: true, runId: true, project: { select: { name: true } }, editorProject: { select: { name: true } } } });
  if (!render) return false;
  await tx.render.update({ where: { id: render.id }, data: { status: "canceled", statusText: `Canceled by ${args.byUserName}` } });
  if (!render.runId) return true;
  const steps = await tx.runStep.findMany({ where: { runId: render.runId, status: { in: ["queued", "running", "paused"] } }, select: { id: true, attempts: true } });
  for (const st of steps) {
    const reserve = await tx.agentSpend.findUnique({ where: { stepId_attempt_kind: { stepId: st.id, attempt: st.attempts, kind: "reserve" } } });
    const closed = reserve ? await tx.agentSpend.findFirst({ where: { stepId: st.id, attempt: st.attempts, kind: "release" }, select: { id: true } }) : null;
    if (reserve && !closed) {
      await tx.agentSpend.create({ data: { agentId: null, runId: render.runId, stepId: st.id, attempt: st.attempts, kind: "settle", credits: 0, weekStart: reserve.weekStart } });
      await tx.agentSpend.create({ data: { agentId: null, runId: render.runId, stepId: st.id, attempt: st.attempts, kind: "release", credits: reserve.credits, weekStart: reserve.weekStart } });
    }
  }
  await tx.runStep.updateMany({ where: { runId: render.runId, status: { in: ["queued", "running", "paused"] } }, data: { status: "canceled", finishedAt: now } });
  const released = await tx.agentSpend.findMany({ where: { runId: render.runId, kind: "release" }, select: { credits: true } });
  const run = await tx.agentRun.update({ where: { id: render.runId }, data: { status: "canceled", finishedAt: now, actualCredits: 0, refundedCredits: released.reduce((n, e) => n + e.credits, 0) }, select: { id: true, number: true } });
  await recordActivity(tx, { orgId: render.orgId, workspaceId: args.workspaceId, runId: run.id, type: "run.canceled", status: "canceled", title: `Render #${run.number} canceled`, detail: `${render.project?.name ?? render.editorProject?.name ?? "Render"} · by ${args.byUserName}` });
  return true;
}
