/**
 * End-to-end check of Milestone 4S slice 3 (ED-02) against the real database: edits save as numbered versions,
 * a stale save is refused, Nelio AI edits come back as previews to accept or undo, the instant ones are free,
 * "Ask Nelio AI" runs through the worker with a reservation that is settled (or released when nothing was done),
 * and a preview made on an older version can't be applied. One request goes to the real Nelio AI when AI_API_KEY
 * is set, on a transcript fixture. Hides its test records afterwards.
 * Usage: pnpm --filter @nelio/worker-node check:editor-workspace
 */
import { randomUUID } from "node:crypto";
import { acceptAiEdit, aiEditView, createEditorProject, db, EDITOR_CONFLICT, getAiEdit, saveEditorTimeline, startAiEdit, undoAiEdit } from "@nelio/db";
import { aiEditEstimate, duration, parseTimeline, split, video, type EditPlan, type Timeline, type Word } from "@nelio/domain";
import { editorAi } from "../src/editor";
import { processStep } from "../src/steps";

let failures = 0;
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x))?.slice(0, 400);
const check = (label: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${show(got)})`}`);
  if (!ok) failures++;
};
const tag = `zz-ew-${Date.now().toString(36)}`;
const client = db();
const user = randomUUID();
const orgIds: string[] = [];

// A 42-second talk: "um"s, "uh"s and two long pauses, three sentences.
const SENTENCES: [number, string][] = [
  [0, "Okay, um, stop budgeting like this."],
  [4_000, "Everyone tells you to write down every single expense, uh, every day."],
  [12_500, "And nobody actually does that for more than a week."],
  [19_000, "So here is what works instead: one, um, automatic transfer on payday."],
  [30_000, "You move the money first, then spend what is left without guilt."],
  [37_500, "That is it. Try it for a month."],
];
function fixtureWords(): Word[] {
  const out: Word[] = [];
  for (const [start, text] of SENTENCES) {
    let at = start;
    for (const w of text.split(" ")) {
      out.push({ w, s: at, e: at + 320, sp: 0 });
      at += 380;
    }
  }
  return out;
}

const load = async (id: string) => {
  const p = await client.editorProject.findUniqueOrThrow({ where: { id }, include: { revisions: { orderBy: { number: "asc" } } } });
  const t = parseTimeline(p.timeline);
  return { p, t: t.ok ? t.timeline : (null as unknown as Timeline) };
};
/**
 * The test workspace stays paused, so a deployed worker that picks the step up from the queue only parks it
 * ("paused"). Once that has happened (or nothing picked it up), the check unpauses and runs the step itself.
 */
let wsId = "";
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const runAsk = async (editId: string) => {
  const e = await client.editorAiEdit.findUniqueOrThrow({ where: { id: editId } });
  const step = await client.runStep.findFirstOrThrow({ where: { runId: e.runId! } });
  for (let i = 0; i < 16; i++) {
    const ob = await client.outboxEvent.findFirst({ where: { payload: { path: ["stepId"], equals: step.id } }, select: { dispatchedAt: true } });
    const st = await client.runStep.findUniqueOrThrow({ where: { id: step.id }, select: { status: true } });
    if (st.status !== "queued" || (i >= 6 && !ob?.dispatchedAt)) break;
    await sleep(500);
  }
  await client.runStep.update({ where: { id: step.id }, data: { status: "queued" } });
  await client.agentRun.update({ where: { id: e.runId! }, data: { status: "queued" } });
  await client.workspace.update({ where: { id: wsId }, data: { pausedAt: null } });
  try {
    return { note: await processStep(step.id), runId: e.runId!, stepId: step.id };
  } finally {
    await client.workspace.update({ where: { id: wsId }, data: { pausedAt: new Date() } });
  }
};
const spendOf = async (runId: string) => {
  const rows = await client.agentSpend.findMany({ where: { runId }, select: { kind: true, credits: true } });
  const sum = (k: string) => rows.filter((r) => r.kind === k).reduce((n, r) => n + r.credits, 0);
  return { reserve: sum("reserve"), settle: sum("settle"), release: sum("release") };
};

try {
  await client.user.create({ data: { id: user, email: `${tag}@nelio-test.invalid`, fullName: "Workspace Check" } });
  const org = await client.organization.create({ data: { name: tag, slug: tag, accountType: "creator", plan: "creator_pro" } });
  orgIds.push(org.id);
  await client.organizationMembership.create({ data: { orgId: org.id, userId: user, role: "owner" } });
  const ws = await client.workspace.create({ data: { orgId: org.id, name: `Check ${tag}`, slug: tag, pausedAt: new Date() } });
  wsId = ws.id;
  const other = await client.organization.create({ data: { name: `${tag}-b`, slug: `${tag}-b`, accountType: "creator", plan: "free" } });
  orgIds.push(other.id);
  const ows = await client.workspace.create({ data: { orgId: other.id, name: `Other ${tag}`, slug: `${tag}-b` } });
  const mk = (wsId: string, orgId: string) => client.mediaAsset.create({
    data: { orgId, workspaceId: wsId, filename: "budget_myths.mp4", contentType: "video/mp4", sizeBytes: BigInt(40_000_000), durationSec: 42, storageKey: `check/${randomUUID()}`, status: "ready", rights: "own", rightsRef: `r-${randomUUID().slice(0, 6)}`, uploadedByUserId: user },
  });
  const asset = await mk(ws.id, org.id);
  const foreign = await mk(ows.id, other.id);
  await client.transcript.create({ data: { assetId: asset.id, workspaceId: ws.id, language: "en", quality: "balanced", words: fixtureWords() as object } });

  const made = await createEditorProject(client, { orgId: org.id, workspaceId: ws.id, userId: user, userName: "Workspace Check", source: { kind: "asset", assetId: asset.id } });
  if (!made.ok) throw new Error(made.error);
  const pid = made.projectId;
  const base = { workspaceId: ws.id, projectId: pid, userId: user };

  // --- Saving numbered versions.
  const v1 = (await load(pid)).t;
  const edited = split(v1, video(v1).clips[0]!.id, 20_000);
  const s2 = await saveEditorTimeline(client, { ...base, baseVersion: 1, timeline: edited });
  check("a save becomes version 2", s2.ok && s2.version === 2 && s2.changed, s2);
  const { p: p2 } = await load(pid);
  check("version 2 is stored as a revision with the split", p2.version === 2 && p2.revisions.length === 2 && video((parseTimeline(p2.revisions[1]!.timeline) as { timeline: Timeline }).timeline).clips.length === 2, p2.revisions.length);
  const same = await saveEditorTimeline(client, { ...base, baseVersion: 2, timeline: edited });
  check("saving without changes doesn't add a version", same.ok && !same.changed && same.version === 2, same);
  const stale = await saveEditorTimeline(client, { ...base, baseVersion: 1, timeline: v1 });
  check("a save on an older version is refused as a conflict", !stale.ok && stale.conflict === true && stale.error === EDITOR_CONFLICT, stale);
  const bad = structuredClone(edited);
  video(bad).clips[0] = { ...video(bad).clips[0]!, assetId: foreign.id } as never;
  const foreignSave = await saveEditorTimeline(client, { ...base, baseVersion: 2, timeline: bad });
  check("a timeline with another workspace's video is refused", !foreignSave.ok && /deleted/.test(foreignSave.error), foreignSave);
  const junk = await saveEditorTimeline(client, { ...base, baseVersion: 2, timeline: { v: 1, tracks: [] } });
  check("a malformed timeline is refused with a friendly message", !junk.ok && !/zod|invalid_type/i.test(junk.error), junk);
  const ghost = await saveEditorTimeline(client, { ...base, projectId: randomUUID(), baseVersion: 1, timeline: edited });
  check("a project in another workspace is not found", !ghost.ok && ghost.error === "This project was deleted.", ghost);

  // --- Instant Nelio AI edits: free, previews, accept and undo.
  const sil = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "silences", baseVersion: 2 });
  const silRow = sil.ok ? await getAiEdit(client, ws.id, sil.editId) : null;
  const silView = silRow ? aiEditView(silRow, edited) : null;
  check("Remove silences comes back as a preview at once", silView?.status === "preview" && Boolean(silView.proposed) && duration(silView.proposed!) < duration(edited), silView?.summary);
  check("the preview names what it did", Boolean(silView?.summary && /pauses? cut, saves 0:\d\d/.test(silView.summary)) && Boolean(silView?.change?.includes("→")), silView);
  check("instant edits cost nothing and start no run", silRow?.estimatedCredits === 0 && (await client.editorAiEdit.findUniqueOrThrow({ where: { id: silRow!.id } })).runId === null);
  const fil = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "fillers", baseVersion: 2 });
  const silAfter = silRow ? await client.editorAiEdit.findUniqueOrThrow({ where: { id: silRow.id } }) : null;
  check("a new edit replaces a preview nobody accepted", silAfter?.status === "undone", silAfter?.status);
  const filView = fil.ok ? aiEditView((await getAiEdit(client, ws.id, fil.editId))!, edited) : null;
  check("Remove filler words finds the three fillers", filView?.status === "preview" && /^3 filler words cut/.test(filView.summary ?? ""), filView?.summary);
  const acc = fil.ok ? await acceptAiEdit(client, { workspaceId: ws.id, editId: fil.editId, userId: user }) : null;
  const { p: p3, t: t3 } = await load(pid);
  check("Accept edit saves version 3 noted as a Nelio AI edit", acc?.ok === true && p3.version === 3 && p3.revisions.at(-1)?.note === "Nelio AI: Remove filler words", p3.revisions.at(-1)?.note);
  check("accepting twice is refused", fil.ok && !(await acceptAiEdit(client, { workspaceId: ws.id, editId: fil.editId, userId: user })).ok);
  const ev = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "enhance_voice", baseVersion: 3 });
  const evView = ev.ok ? aiEditView((await getAiEdit(client, ws.id, ev.editId))!, t3) : null;
  check("Enhance voice previews the setting and says what it does", evView?.proposed?.enhanceVoice === true && /background noise/.test(evView.summary ?? ""), evView?.summary);
  const und = ev.ok ? await undoAiEdit(client, { workspaceId: ws.id, editId: ev.editId }) : null;
  check("Undo drops the preview and leaves version 3", und?.ok === true && (await load(pid)).p.version === 3);
  const gated = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "reframe", baseVersion: 3 });
  check("Auto reframe is refused as coming soon", !gated.ok && /coming soon/.test(gated.error), gated);
  const staleEdit = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "silences", baseVersion: 2 });
  check("an edit on an older version is refused", !staleEdit.ok && staleEdit.conflict === true, staleEdit);

  // --- Ask Nelio AI through the worker, with a fixed plan (deterministic).
  const realPlan = editorAi.planEdit;
  const realTighten = editorAi.tightenLines;
  const fixed = (p: Partial<EditPlan>) => async (): Promise<EditPlan> => ({ understood: true, summary: "ok", keep: null, cuts: [], removeSilences: false, removeFillers: false, tightenCaptions: false, hook: null, captionStyle: null, captionSizePct: null, highlightKeywords: null, enhanceVoice: null, ...p });
  editorAi.planEdit = fixed({ keep: { s: 4_000, e: 34_000 }, removeSilences: true, hook: "Stop budgeting like this", tightenCaptions: true });
  editorAi.tightenLines = async (lines) => lines.slice(0, 2).map((l) => ({ key: l.key, text: "Shorter." }));
  const ask = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "ask", prompt: "Make it 30 seconds and punchier", baseVersion: 3 });
  const queued = ask.ok ? await client.editorAiEdit.findUniqueOrThrow({ where: { id: ask.editId } }) : null;
  check("Ask Nelio AI queues a run with the estimate", queued?.status === "queued" && queued.estimatedCredits === aiEditEstimate(duration(t3)) && Boolean(queued.runId), queued);
  check("the run is queued through the outbox", queued?.runId ? (await client.outboxEvent.count({ where: { payload: { path: ["stepId"], equals: (await client.runStep.findFirstOrThrow({ where: { runId: queued.runId } })).id } } })) === 1 : false);
  const second = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "silences", baseVersion: 3 });
  check("a second edit waits while one is running", !second.ok && /still working/.test(second.error), second);
  const r1 = ask.ok ? await runAsk(ask.editId) : null;
  const askView = ask.ok ? aiEditView((await getAiEdit(client, ws.id, ask.editId))!, t3) : null;
  check("the worker turns the plan into a preview", r1?.note === "done" && askView?.status === "preview", { note: r1?.note, s: askView?.status, sum: askView?.summary });
  check("the preview keeps 30 s, cuts the pauses inside it, sets the hook and says so", Boolean(askView?.proposed && duration(askView.proposed) < 30_000 && duration(askView.proposed) > 10_000 && /^Kept the strongest 30 seconds, /.test(askView.summary ?? "") && askView.proposed.hook === "Stop budgeting like this"), askView?.proposed && duration(askView.proposed));
  check("the steps are shown done, with tightened lines counted", Boolean(askView?.steps.length && askView.steps.every((s) => s.state === "done") && askView.steps.some((s) => s.label === "Find the strongest 30 seconds") && askView.steps.find((s) => s.label === "Tighten captions")?.detail === "2 lines"), askView?.steps);
  check("two caption lines were tightened", Object.values(askView?.proposed?.captions.overrides ?? {}).filter((x) => x === "Shorter.").length === 2, askView?.proposed?.captions.overrides);
  const sp1 = r1 ? await spendOf(r1.runId) : null;
  check("credits: reserved, settled and the rest refunded", Boolean(sp1 && sp1.reserve === queued!.estimatedCredits && sp1.settle + sp1.release === sp1.reserve && sp1.settle > 0), sp1);
  const run1 = r1 ? await client.agentRun.findUniqueOrThrow({ where: { id: r1.runId } }) : null;
  check("the run is done and in the activity feed", run1?.status === "done" && (await client.activityEvent.count({ where: { runId: r1!.runId, type: "run.done" } })) === 1, run1?.status);
  // Someone saves in another tab before the preview is accepted.
  await saveEditorTimeline(client, { ...base, baseVersion: 3, timeline: { ...t3, hook: "Saved elsewhere" } });
  const late = ask.ok ? await acceptAiEdit(client, { workspaceId: ws.id, editId: ask.editId, userId: user }) : null;
  check("a preview made on an older version can't be applied", late?.ok === false && late.conflict === true && (await load(pid)).p.version === 4, late);

  // --- Nelio AI can't do it: nothing charged.
  editorAi.planEdit = fixed({ understood: false, summary: "Adding music isn’t something I can do here yet." });
  const nope = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "ask", prompt: "Add a beat drop", baseVersion: 4 });
  const r2 = nope.ok ? await runAsk(nope.editId) : null;
  const nopeRow = nope.ok ? await client.editorAiEdit.findUniqueOrThrow({ where: { id: nope.editId } }) : null;
  const sp2 = r2 ? await spendOf(r2.runId) : null;
  check("a request it can't do is declined with its reason", nopeRow?.status === "declined" && /music/.test(nopeRow.summary ?? ""), nopeRow?.summary);
  check("…and nothing is charged", sp2?.settle === 0 && sp2.release === sp2.reserve, sp2);

  // --- The project moves on while the run waits: blocked, edit failed, nothing charged.
  editorAi.planEdit = fixed({ removeFillers: true });
  const moved = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "ask", prompt: "Remove the ums", baseVersion: 4 });
  await saveEditorTimeline(client, { ...base, baseVersion: 4, timeline: { ...(await load(pid)).t, hook: "Moved on" } });
  const r3 = moved.ok ? await runAsk(moved.editId) : null;
  const movedRow = moved.ok ? await client.editorAiEdit.findUniqueOrThrow({ where: { id: moved.editId } }) : null;
  check("an edit whose project moved on fails without charging", r3?.note.startsWith("blocked") === true && movedRow?.status === "failed" && /Nothing was charged/.test(movedRow.summary ?? ""), { note: r3?.note, row: movedRow?.status });

  // --- One real request to Nelio AI on the fixture.
  editorAi.planEdit = realPlan;
  editorAi.tightenLines = realTighten;
  if (process.env.AI_API_KEY) {
    const { t: t5, p: p5 } = await load(pid);
    const real = await startAiEdit(client, { orgId: org.id, workspaceId: ws.id, projectId: pid, userId: user, userName: "Check", action: "ask", prompt: "Keep the strongest 20 seconds and remove the filler words", baseVersion: p5.version });
    const r4 = real.ok ? await runAsk(real.editId) : null;
    const v = real.ok ? aiEditView((await getAiEdit(client, ws.id, real.editId))!, t5) : null;
    check("real Nelio AI returns a preview for a plain-words request", r4?.note === "done" && v?.status === "preview" && Boolean(v.proposed), { note: r4?.note, status: v?.status, summary: v?.summary });
    const d = v?.proposed ? duration(v.proposed) : 0;
    check("…about 20 seconds long, with the filler words gone", d >= 12_000 && d <= 24_000, d);
    console.log(`      Nelio AI: ${v?.change} · ${v?.summary} · steps: ${v?.steps.map((s) => s.label).join(" / ")}`);
    if (real.ok && v?.status === "preview") {
      const a = await acceptAiEdit(client, { workspaceId: ws.id, editId: real.editId, userId: user });
      check("…and it can be accepted as the next version", a.ok && (await load(pid)).p.version === p5.version + 1, a);
    }
  } else console.log("SKIP  real Nelio AI request (AI_API_KEY not set)");
} catch (e) {
  failures++;
  console.log("FAIL  unexpected error:", e instanceof Error ? e.message.replace(/(postgres(ql)?|rediss?|https?):\/\/\S+/g, "[url]") : e);
} finally {
  for (const orgId of orgIds) {
    await client.editorProject.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.mediaAsset.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.workspace.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.organization.update({ where: { id: orgId }, data: { deletedAt: new Date() } }).catch(() => {});
  }
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll editor workspace checks passed");
  await client.$disconnect();
  process.exit(failures ? 1 : 0);
}
