/**
 * End-to-end check of Milestone 4S slice 2 (ED-01) against the real database: Editor projects start blank, from a
 * video, a saved clip and a finished export, with version 1 and an activity entry; the gates refuse other
 * workspaces' videos, videos that aren't ready and missing sources; a render belongs to exactly one kind of
 * project; storage is measured against the plan. No files, AI or transcription. Hides its test records afterwards.
 * Usage: pnpm --filter @nelio/worker-node check:editor
 */
import { randomUUID } from "node:crypto";
import { createEditorProject, db, orgStorageBytes, type EditorStart } from "@nelio/db";
import { duration, parseTimeline, storageStatus } from "@nelio/domain";

let failures = 0;
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x));
const check = (label: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${show(got)})`}`);
  if (!ok) failures++;
};
const rejects = async (label: string, fn: () => Promise<unknown>) => {
  try { await fn(); check(label, false, "accepted"); } catch { check(label, true); }
};
const tag = `zz-ed-${Date.now().toString(36)}`;
const client = db();
const user = randomUUID();
const orgIds: string[] = [];

try {
  await client.user.create({ data: { id: user, email: `${tag}@nelio-test.invalid`, fullName: "Editor Check" } });
  const org = await client.organization.create({ data: { name: tag, slug: tag, accountType: "creator", plan: "creator_pro" } });
  orgIds.push(org.id);
  await client.organizationMembership.create({ data: { orgId: org.id, userId: user, role: "owner" } });
  const ws = await client.workspace.create({ data: { orgId: org.id, name: `Check ${tag}`, slug: tag } });
  const other = await client.organization.create({ data: { name: `${tag}-b`, slug: `${tag}-b`, accountType: "creator", plan: "free" } });
  orgIds.push(other.id);
  const ows = await client.workspace.create({ data: { orgId: other.id, name: `Other ${tag}`, slug: `${tag}-b` } });

  const asset = (wsId: string, orgId: string, status: "ready" | "processing", size = 2_000_000_000) =>
    client.mediaAsset.create({
      data: {
        orgId, workspaceId: wsId, filename: "budget_talk.mp4", contentType: "video/mp4", sizeBytes: BigInt(size), durationSec: 76,
        storageKey: `check/${randomUUID()}`, status, rights: "own", rightsRef: `r-${randomUUID().slice(0, 6)}`, uploadedByUserId: user,
      },
    });
  const ready = await asset(ws.id, org.id, "ready");
  const processing = await asset(ws.id, org.id, "processing");
  const foreign = await asset(ows.id, other.id, "ready");
  const clip = await client.clipProject.create({ data: { orgId: org.id, workspaceId: ws.id, assetId: ready.id, name: "Stop budgeting like this", startMs: 4_000, endMs: 46_000, hook: "Stop this", format: "1:1", version: 1, createdById: user } });
  const render = await client.render.create({ data: { orgId: org.id, workspaceId: ws.id, projectId: clip.id, revision: 1, hook: "Jollof on a budget", captionStyle: "bold_pop", format: "9:16", status: "ready", estimatedCredits: 4, sizeBytes: BigInt(500_000_000), createdById: user } });

  const make = (source: EditorStart, wsId = ws.id, orgId = org.id) => createEditorProject(client, { orgId, workspaceId: wsId, userId: user, userName: "Editor Check", source });
  const load = async (id: string) => {
    const p = await client.editorProject.findUniqueOrThrow({ where: { id }, include: { revisions: true } });
    const t = parseTimeline(p.timeline);
    return { p, t: t.ok ? t.timeline : null };
  };

  // --- Blank.
  const blank = await make({ kind: "blank", format: "16:9" });
  check("blank project is created", blank.ok, blank);
  if (blank.ok) {
    const { p, t } = await load(blank.projectId);
    check("blank: 16:9, empty timeline, no cover", p.format === "16:9" && t !== null && duration(t) === 0 && p.coverAssetId === null && p.origin === "blank", { f: p.format, cover: p.coverAssetId, t });
    check("blank: version 1 saved as revision 1", p.version === 1 && p.revisions.length === 1 && p.revisions[0]?.number === 1 && p.revisions[0]?.note === "Created", p.revisions);
  }
  // --- From a whole video.
  const fromAsset = await make({ kind: "asset", assetId: ready.id });
  check("from a video is created", fromAsset.ok, fromAsset);
  if (fromAsset.ok) {
    const { p, t } = await load(fromAsset.projectId);
    check("from a video: the whole 76 s on the video track", p.durationMs === 76_000 && t?.tracks.find((x) => x.kind === "video")?.clips.length === 1 && p.coverAssetId === ready.id && p.name === "budget_talk · edit", { d: p.durationMs, name: p.name });
  }
  // --- From a saved clip.
  const fromClip = await make({ kind: "clip", projectId: clip.id });
  check("from a clip is created", fromClip.ok, fromClip);
  if (fromClip.ok) {
    const { p, t } = await load(fromClip.projectId);
    check("from a clip: its range, format and hook", p.durationMs === 42_000 && p.format === "1:1" && t?.hook === "Stop this" && p.origin === "clip", { d: p.durationMs, f: p.format, hook: t?.hook });
  }
  // --- From an export.
  const fromExport = await make({ kind: "export", renderId: render.id });
  check("from an export is created", fromExport.ok, fromExport);
  if (fromExport.ok) {
    const { p, t } = await load(fromExport.projectId);
    check("from an export: the clip's range with the export's format and hook", p.durationMs === 42_000 && p.format === "9:16" && t?.hook === "Jollof on a budget" && p.origin === "export", { d: p.durationMs, f: p.format });
  }

  // --- Gates.
  const r1 = await make({ kind: "asset", assetId: processing.id });
  check("refuses a video that isn't ready", !r1.ok && r1.error === "This video isn’t ready to edit yet.", r1);
  const r2 = await make({ kind: "asset", assetId: foreign.id });
  check("refuses another workspace's video", !r2.ok && r2.error === "This video was deleted.", r2);
  const r3 = await make({ kind: "clip", projectId: randomUUID() });
  check("refuses a clip that doesn't exist", !r3.ok, r3);
  await client.render.update({ where: { id: render.id }, data: { status: "failed" } });
  const r4 = await make({ kind: "export", renderId: render.id });
  check("refuses an export that isn't ready", !r4.ok && r4.error === "This export isn’t available any more.", r4);
  await client.render.update({ where: { id: render.id }, data: { status: "ready" } });

  const acts = await client.activityEvent.count({ where: { workspaceId: ws.id, type: "editor.project_created" } });
  check("each new project is in the activity feed", acts === 4, acts);

  // --- One render queue: a render belongs to exactly one kind of project (D-4S-3).
  const edId = fromClip.ok ? fromClip.projectId : randomUUID();
  const base = { orgId: org.id, workspaceId: ws.id, revision: 1, hook: "x", captionStyle: "bold_pop", format: "9:16", estimatedCredits: 1, createdById: user };
  await rejects("database refuses a render with both projects", () => client.render.create({ data: { ...base, projectId: clip.id, editorProjectId: edId } }));
  await rejects("database refuses a render with neither project", () => client.render.create({ data: { ...base } }));
  const edRender = await client.render.create({ data: { ...base, editorProjectId: edId, status: "ready", sizeBytes: BigInt(300_000_000) } });
  check("database accepts an Editor render", Boolean(edRender.id));

  // --- Storage against the plan (D-4S-5): two 2 GB videos, plus 0.5 GB and 0.3 GB of finished exports.
  const used = await orgStorageBytes(client, org.id);
  check("storage counts this org's uploads and finished exports only", used === 4_800_000_000, used);
  check("storage reads 4 of 100 GB on Creator Pro", storageStatus("creator_pro", used).label === "4 of 100 GB", storageStatus("creator_pro", used));
  const otherUsed = await orgStorageBytes(client, other.id);
  check("free plan with 2 of 5 GB is fine", otherUsed === 2_000_000_000 && storageStatus("free", otherUsed).level === "ok", otherUsed);
  await client.mediaAsset.update({ where: { id: foreign.id }, data: { sizeBytes: BigInt(4_600_000_000) } });
  check("free plan at 4.6 of 5 GB warns", storageStatus("free", await orgStorageBytes(client, other.id)).level === "near");
  await client.mediaAsset.update({ where: { id: foreign.id }, data: { sizeBytes: BigInt(5_000_000_000) } });
  check("free plan at 5 of 5 GB is full", storageStatus("free", await orgStorageBytes(client, other.id)).level === "full");
  await client.mediaAsset.update({ where: { id: foreign.id }, data: { deletedAt: new Date() } });
  check("deleted uploads stop counting", (await orgStorageBytes(client, other.id)) === 0);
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
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll editor checks passed");
  await client.$disconnect();
  process.exit(failures ? 1 : 0);
}
