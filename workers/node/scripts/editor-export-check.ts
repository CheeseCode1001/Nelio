/**
 * End-to-end check of Milestone 4S slice 4 (ED-03, ED-04) against the real database, storage and FFmpeg: an
 * Editor timeline (two cuts with a fade, speed, picture adjustment, picture in picture, music, text, hook and
 * captions) is exported through the render queue and the file is checked: length, size, sound, and frames
 * saved for a look (the burned-in hook, captions and text). Also: the gates (storage full, trial exports,
 * missing source), credits settled, a square 720p export without captions, and a template start.
 * Usage: pnpm --filter @nelio/worker-node check:editor-export
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorProject, db, deleteObject, editorExportBlock, editorRenderView, putObject, saveEditorTimeline, signedGetUrl, startEditorRender, storageKeys } from "@nelio/db";
import { addClip, duration, editorExportEstimate, mediaClip, parseTimeline, timelineFrom, trim, video, type Timeline, type Word } from "@nelio/domain";
import { ffmpeg, probe } from "../src/ffmpeg";
import { processStep } from "../src/steps";

let failures = 0;
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x))?.slice(0, 400);
const check = (label: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${show(got)})`}`);
  if (!ok) failures++;
};
const tag = `zz-ex-${Date.now().toString(36)}`;
const client = db();
const user = randomUUID();
const orgIds: string[] = [];
const keys: string[] = [];
const frames = join(tmpdir(), `nelio-export-check-${Date.now().toString(36)}`);
let wsId = "";
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

/** Runs a queued step here; the workspace stays paused so a deployed worker only parks it (see the workspace check). */
async function run(renderId: string): Promise<string> {
  const r = await client.render.findUniqueOrThrow({ where: { id: renderId }, select: { runId: true } });
  const step = await client.runStep.findFirstOrThrow({ where: { runId: r.runId! } });
  for (let i = 0; i < 16; i++) {
    const ob = await client.outboxEvent.findFirst({ where: { payload: { path: ["stepId"], equals: step.id } }, select: { dispatchedAt: true } });
    const st = await client.runStep.findUniqueOrThrow({ where: { id: step.id }, select: { status: true } });
    if (st.status !== "queued" || (i >= 6 && !ob?.dispatchedAt)) break;
    await sleep(500);
  }
  await client.runStep.update({ where: { id: step.id }, data: { status: "queued" } });
  await client.agentRun.update({ where: { id: r.runId! }, data: { status: "queued" } });
  await client.workspace.update({ where: { id: wsId }, data: { pausedAt: null } });
  try {
    const t0 = Date.now();
    const note = await processStep(step.id);
    console.log(`      render_edit: ${note} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return note;
  } finally {
    await client.workspace.update({ where: { id: wsId }, data: { pausedAt: new Date() } });
  }
}

try {
  await mkdir(frames, { recursive: true });
  await client.user.create({ data: { id: user, email: `${tag}@nelio-test.invalid`, fullName: "Export Check" } });
  const org = await client.organization.create({ data: { name: tag, slug: tag, accountType: "creator", plan: "creator_pro" } });
  orgIds.push(org.id);
  await client.organizationMembership.create({ data: { orgId: org.id, userId: user, role: "owner" } });
  const ws = await client.workspace.create({ data: { orgId: org.id, name: tag, slug: tag, pausedAt: new Date() } });
  wsId = ws.id;
  await client.brandKit.create({ data: { workspaceId: ws.id, orgId: org.id, name: "Ada", isDefault: true, primary: "#0B0B14", accent: "#FFD43B", colours: ["#B6F24A"] } }).catch(() => null);

  // The fixture video in storage, ready, with a transcript laid out from its script (timing is approximate).
  const file = await readFile(new URL("../fixtures/budgeting_talk.mp4", import.meta.url));
  const asset = await client.mediaAsset.create({ data: { orgId: org.id, workspaceId: ws.id, filename: "budgeting_talk.mp4", contentType: "video/mp4", sizeBytes: BigInt(file.length), durationSec: 76, storageKey: `pending/${randomUUID()}`, status: "ready", rights: "own", rightsRef: "r-ex", uploadedByUserId: user } });
  const key = storageKeys.source(ws.id, asset.id, "mp4");
  keys.push(key);
  await client.mediaAsset.update({ where: { id: asset.id }, data: { storageKey: key } });
  await putObject(key, file, "video/mp4");
  const script = (await readFile(new URL("../fixtures/script.txt", import.meta.url), "utf8")).split(/\s+/).filter(Boolean);
  const words: Word[] = script.map((w, i) => ({ w, s: Math.round((i * 76_000) / script.length), e: Math.round(((i + 0.85) * 76_000) / script.length), sp: 0 }));
  await client.transcript.create({ data: { assetId: asset.id, workspaceId: ws.id, language: "en", quality: "balanced", words: words as object } });

  // The edit: 0–10 s and 20–30 s (fade, brighter, 1.25×), a lower third, a title, picture in picture and music.
  const made = await createEditorProject(client, { orgId: org.id, workspaceId: ws.id, userId: user, userName: "Check", source: { kind: "asset", assetId: asset.id } });
  if (!made.ok) throw new Error(made.error);
  const pid = made.projectId;
  let t: Timeline = timelineFrom(asset.id, 0, 76_000, "9:16", "Stop budgeting like this");
  t = trim(t, video(t).clips[0]!.id, 0, 10_000);
  video(t).clips.push(mediaClip(asset.id, 20_000, 30_000, { speed: 1.25, transitionIn: { type: "fade", ms: 600 }, adjust: { brightness: 0.1, contrast: 1.1, saturation: 1.3 } }));
  t = addClip(t, "text", { id: "lt", kind: "text", text: "Pay yourself first", style: "lower_third", atMs: 1_000, durMs: 6_000, color: "#B6F24A" });
  t = addClip(t, "text", { id: "ti", kind: "text", text: "#1", style: "title", atMs: 11_000, durMs: 4_000 });
  t = addClip(t, "overlay", mediaClip(asset.id, 40_000, 44_000, { atMs: 3_000, volume: 0, box: { x: 0.6, y: 0.06, w: 0.34, h: 0.24 } }));
  t = addClip(t, "music", mediaClip(asset.id, 50_000, 60_000, { atMs: 0, volume: 25 }));
  t.enhanceVoice = true;
  const saved = await saveEditorTimeline(client, { workspaceId: ws.id, projectId: pid, userId: user, baseVersion: 1, timeline: t });
  check("the edit saves as version 2", saved.ok && saved.version === 2, saved);
  const expectMs = duration(t);
  check("timeline length is 10 s + 8 s at 1.25×", expectMs === 18_000, expectMs);

  // --- Gates.
  check("nothing blocks a normal export", (await editorExportBlock(client, { orgId: org.id, workspaceId: ws.id, projectId: pid })) === null);
  const stale = await client.$transaction((tx) => startEditorRender(tx, { projectId: pid, userId: user, userName: "Check", baseVersion: 1, settings: { format: "9:16", resolution: "1080p", burnCaptions: true } }));
  check("an export of an older version is refused", !stale.ok && stale.conflict === true, stale);

  // --- Export 1: 9:16 1080p with captions.
  const started = await client.$transaction((tx) => startEditorRender(tx, { projectId: pid, userId: user, userName: "Check", baseVersion: 2, settings: { format: "9:16", resolution: "1080p", burnCaptions: true } }));
  check("the export is queued with the estimate", started.ok && (await client.render.findUniqueOrThrow({ where: { id: started.ok ? started.renderId : "" } })).estimatedCredits === editorExportEstimate(expectMs), started);
  if (!started.ok) throw new Error("no render");
  const again = await client.$transaction((tx) => startEditorRender(tx, { projectId: pid, userId: user, userName: "Check", baseVersion: 2, settings: { format: "9:16", resolution: "1080p", burnCaptions: true } }));
  check("asking twice returns the same export", again.ok && again.renderId === started.renderId && again.existing, again);
  const rv0 = await editorRenderView(client, ws.id, { projectId: pid });
  check("the editor sees it queued", rv0?.status === "queued", rv0);
  const note = await run(started.renderId);
  const r1 = await client.render.findUniqueOrThrow({ where: { id: started.renderId } });
  check("the export finishes", note === "done" && r1.status === "ready" && Boolean(r1.storageKey), { note, status: r1.status, text: r1.statusText });
  const spend = await client.agentSpend.findMany({ where: { runId: r1.runId! }, select: { kind: true, credits: true } });
  const sum = (k: string) => spend.filter((s) => s.kind === k).reduce((n, s) => n + s.credits, 0);
  check("credits reserved and settled at the estimate", sum("reserve") === r1.estimatedCredits && sum("settle") === r1.actualCredits && r1.actualCredits === r1.estimatedCredits, spend);
  if (r1.storageKey) {
    keys.push(r1.storageKey);
    const url = await signedGetUrl(r1.storageKey, { expiresIn: 900 });
    const p = await probe(url);
    check("the file is 1080 × 1920 with sound", p.width === 1080 && p.height === 1920 && p.hasAudio, p);
    check("the file is 18 s long, as the timeline", Math.abs(p.durationSec - 18) < 0.4, p.durationSec);
    for (const s of [1, 4, 12.5]) await ffmpeg(["-ss", String(s), "-i", url, "-frames:v", "1", "-y", join(frames, `export-${s}s.png`)], new AbortController().signal);
    console.log(`      frames saved in ${frames}`);
  }
  const view = await editorRenderView(client, ws.id, { projectId: pid });
  check("the editor sees it ready", view?.status === "ready" && view.finishedAt !== null, view);
  const listed = await client.render.count({ where: { workspaceId: ws.id, editorProjectId: pid, status: "ready" } });
  check("the export is in the workspace's renders (CL-05)", listed === 1);

  // --- Export 2: square 720p without captions.
  const sq = await client.$transaction((tx) => startEditorRender(tx, { projectId: pid, userId: user, userName: "Check", baseVersion: 2, settings: { format: "1:1", resolution: "720p", burnCaptions: false } }));
  if (sq.ok) {
    await run(sq.renderId);
    const r2 = await client.render.findUniqueOrThrow({ where: { id: sq.renderId } });
    if (r2.storageKey) {
      keys.push(r2.storageKey);
      const url = await signedGetUrl(r2.storageKey, { expiresIn: 900 });
      const p = await probe(url);
      check("a square 720p export is 720 × 720", r2.status === "ready" && p.width === 720 && p.height === 720, p);
      await ffmpeg(["-ss", "12.5", "-i", url, "-frames:v", "1", "-y", join(frames, "square-12.5s.png")], new AbortController().signal);
    } else check("a square 720p export is 720 × 720", false, r2.statusText);
  } else check("a square 720p export starts", false, sq);

  // --- A missing source fails and refunds.
  const ghost = await client.$transaction((tx) => startEditorRender(tx, { projectId: pid, userId: user, userName: "Check", baseVersion: 2, settings: { format: "16:9", resolution: "720p", burnCaptions: true } }));
  if (ghost.ok) {
    await client.mediaAsset.update({ where: { id: asset.id }, data: { deletedAt: new Date() } });
    const n = await run(ghost.renderId);
    const r3 = await client.render.findUniqueOrThrow({ where: { id: ghost.renderId } });
    const sp = await client.agentSpend.findMany({ where: { runId: r3.runId! }, select: { kind: true, credits: true } });
    check("an export whose source was deleted fails with the reason", n.startsWith("blocked") && r3.status === "failed" && /source file is missing/.test(r3.statusText ?? ""), { n, s: r3.status, t: r3.statusText });
    check("…and is refunded in full", sp.filter((x) => x.kind === "settle").every((x) => x.credits === 0) && sp.filter((x) => x.kind === "release").reduce((a, x) => a + x.credits, 0) === r3.estimatedCredits, sp);
    const blk = await editorExportBlock(client, { orgId: org.id, workspaceId: ws.id, projectId: pid });
    check("the dialog then says the source is missing", blk?.error.startsWith("A clip’s source file is missing") === true, blk);
    await client.mediaAsset.update({ where: { id: asset.id }, data: { deletedAt: null } });
  }

  // --- Storage full and trial exports.
  await client.organization.update({ where: { id: org.id }, data: { plan: "free" } });
  await client.mediaAsset.update({ where: { id: asset.id }, data: { sizeBytes: BigInt(5_000_000_000) } });
  const full = await editorExportBlock(client, { orgId: org.id, workspaceId: ws.id, projectId: pid });
  check("storage full pauses Editor exports", /^Storage full · /.test(full?.error ?? ""), full);
  await client.mediaAsset.update({ where: { id: asset.id }, data: { sizeBytes: BigInt(file.length) } });
  await client.organization.update({ where: { id: org.id }, data: { plan: "trial" } });
  const trial = await editorExportBlock(client, { orgId: org.id, workspaceId: ws.id, projectId: pid });
  check("a trial with both exports used is refused", /both trial exports/.test(trial?.error ?? ""), trial);
  await client.organization.update({ where: { id: org.id }, data: { plan: "creator_pro" } });

  // --- Templates (ED-04).
  const tp = await createEditorProject(client, { orgId: org.id, workspaceId: ws.id, userId: user, userName: "Check", source: { kind: "template", template: "top_5", assetId: asset.id } });
  const tproj = tp.ok ? await client.editorProject.findUniqueOrThrow({ where: { id: tp.projectId } }) : null;
  const tt = tproj ? parseTimeline(tproj.timeline) : null;
  check("a template starts a project with its layout", Boolean(tproj && tproj.origin === "template" && tproj.templateKey === "top_5" && tt?.ok && tt.timeline.tracks.find((x) => x.kind === "text")!.clips.length === 5), tproj?.name);
  check("…in the brand kit's colour, named after the video", Boolean(tt?.ok && tt.timeline.tracks.find((x) => x.kind === "text")!.clips.every((c) => c.kind === "text" && c.color === "#B6F24A") && tproj?.name === "budgeting_talk · Top 5 list"), tproj?.name);
  const empty = await createEditorProject(client, { orgId: org.id, workspaceId: ws.id, userId: user, userName: "Check", source: { kind: "template", template: "podcast", assetId: null } });
  check("a template without a video starts empty and square", empty.ok && (await client.editorProject.findUniqueOrThrow({ where: { id: empty.projectId } })).format === "1:1", empty);
  const bad = await createEditorProject(client, { orgId: org.id, workspaceId: ws.id, userId: user, userName: "Check", source: { kind: "template", template: "nope", assetId: null } });
  check("an unknown template is refused", !bad.ok);
} catch (e) {
  failures++;
  console.log("FAIL  unexpected error:", e instanceof Error ? e.message.replace(/(postgres(ql)?|rediss?|https?):\/\/\S+/g, "[url]").slice(0, 600) : e);
} finally {
  for (const k of keys) await deleteObject(k).catch(() => {});
  for (const orgId of orgIds) {
    await client.editorProject.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.mediaAsset.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.workspace.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.organization.update({ where: { id: orgId }, data: { deletedAt: new Date() } }).catch(() => {});
  }
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll editor export checks passed");
  await client.$disconnect();
  process.exit(failures ? 1 : 0);
}
