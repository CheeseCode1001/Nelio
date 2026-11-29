import { duration, emptyTimeline, templateFor, templateTimeline, timelineFrom, type EditorFormat, type Timeline, type Word } from "@nelio/domain";
import type { Db } from "./client";
import { recordActivity } from "./jobs";
import { licenseForAsset } from "./licensing";

/** Where a new Editor project starts (ED-01 New project and the "Open in Editor" entry points). */
export type EditorStart =
  | { kind: "blank"; format: EditorFormat }
  | { kind: "asset"; assetId: string }
  | { kind: "clip"; projectId: string }
  | { kind: "export"; renderId: string }
  /** ED-04: a template's layout, with a video placed in it or none. */
  | { kind: "template"; template: string; assetId: string | null };

type Fail = { ok: false; error: string };

async function fromTemplate(client: Db, workspaceId: string, src: { template: string; assetId: string | null }): Promise<{ name: string; timeline: Timeline; coverAssetId: string | null; origin: string; templateKey: string } | Fail> {
  const tpl = templateFor(src.template);
  if (!tpl) return { ok: false, error: "That template isn’t available." };
  const kit = await client.brandKit.findFirst({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { colours: true, accent: true } });
  const colour = kit?.colours[0] ?? kit?.accent ?? undefined;
  if (!src.assetId) return { name: `${tpl.title} · edit`, timeline: templateTimeline(tpl, null, { colour }), coverAssetId: null, origin: "template", templateKey: tpl.key };
  const a = await client.mediaAsset.findFirst({ where: { id: src.assetId, workspaceId, deletedAt: null }, select: { id: true, filename: true, status: true, durationSec: true, transcript: { select: { words: true, language: true } } } });
  if (!a) return { ok: false, error: "This video was deleted." };
  if (a.status !== "ready") return { ok: false, error: "This video isn’t ready to edit yet." };
  const lic = await licenseForAsset(client, a.id, { action: "render" });
  if (lic && !lic.check.ok) return { ok: false, error: lic.check.message };
  const name = a.filename.replace(/\.[^.]+$/, "");
  const t = templateTimeline(tpl, { assetId: a.id, durationMs: Math.round((a.durationSec ?? 0) * 1000), words: (a.transcript?.words as unknown as Word[] | undefined) ?? [] }, { colour, hook: name.replace(/[_-]+/g, " "), language: a.transcript?.language });
  if (duration(t) <= 0) return { ok: false, error: "This video has no length to edit." };
  return { name: `${name} · ${tpl.title}`, timeline: t, coverAssetId: a.id, origin: "template", templateKey: tpl.key };
}

async function startingPoint(client: Db, workspaceId: string, src: EditorStart): Promise<{ name: string; timeline: Timeline; coverAssetId: string | null; origin: string; templateKey?: string } | Fail> {
  if (src.kind === "blank") return { name: "Untitled edit", timeline: emptyTimeline(src.format), coverAssetId: null, origin: "blank" };
  if (src.kind === "template") return fromTemplate(client, workspaceId, src);

  let assetId: string, inMs: number, outMs: number | null, format: EditorFormat = "9:16", hook = "", name: string;
  if (src.kind === "asset") {
    const a = await client.mediaAsset.findFirst({ where: { id: src.assetId, workspaceId, deletedAt: null }, select: { id: true, filename: true } });
    if (!a) return { ok: false, error: "This video was deleted." };
    assetId = a.id; inMs = 0; outMs = null; name = a.filename.replace(/\.[^.]+$/, "");
  } else if (src.kind === "clip") {
    const p = await client.clipProject.findFirst({ where: { id: src.projectId, workspaceId }, select: { assetId: true, name: true, hook: true, startMs: true, endMs: true, format: true } });
    if (!p) return { ok: false, error: "This clip was deleted." };
    assetId = p.assetId; inMs = p.startMs; outMs = p.endMs; format = p.format as EditorFormat; hook = p.hook; name = p.name;
  } else {
    const r = await client.render.findFirst({ where: { id: src.renderId, workspaceId, status: "ready" }, select: { hook: true, format: true, project: { select: { assetId: true, name: true, startMs: true, endMs: true } } } });
    if (!r?.project) return { ok: false, error: "This export isn’t available any more." };
    assetId = r.project.assetId; inMs = r.project.startMs; outMs = r.project.endMs; format = r.format as EditorFormat; hook = r.hook; name = r.project.name;
  }

  const asset = await client.mediaAsset.findFirst({ where: { id: assetId, workspaceId, deletedAt: null }, select: { status: true, durationSec: true } });
  if (!asset) return { ok: false, error: "The video behind this was deleted." };
  if (asset.status !== "ready") return { ok: false, error: "This video isn’t ready to edit yet." };
  // Licensed videos: no new edit once the licence is revoked, expired or suspended, or the video was excluded.
  const lic = await licenseForAsset(client, assetId, { action: "render" });
  if (lic && !lic.check.ok) return { ok: false, error: lic.check.message };
  const end = outMs ?? Math.round((asset.durationSec ?? 0) * 1000);
  if (end <= inMs) return { ok: false, error: "This video has no length to edit." };
  return { name: `${name} · edit`, timeline: timelineFrom(assetId, inMs, end, format, hook), coverAssetId: assetId, origin: src.kind };
}

/** Creates an Editor project and its first version (number 1, "Created"). */
export async function createEditorProject(
  client: Db,
  args: { orgId: string; workspaceId: string; userId: string; userName: string; source: EditorStart },
): Promise<{ ok: true; projectId: string } | Fail> {
  const start = await startingPoint(client, args.workspaceId, args.source);
  if ("ok" in start) return start;
  const project = await client.$transaction(async (tx) => {
    const p = await tx.editorProject.create({
      data: {
        orgId: args.orgId, workspaceId: args.workspaceId, name: start.name.slice(0, 120), format: start.timeline.format, timeline: start.timeline as object,
        durationMs: duration(start.timeline), version: 1, coverAssetId: start.coverAssetId, origin: start.origin, templateKey: start.templateKey ?? null, createdById: args.userId,
      },
      select: { id: true },
    });
    await tx.editorRevision.create({ data: { projectId: p.id, number: 1, timeline: start.timeline as object, note: "Created", createdById: args.userId } });
    await recordActivity(tx, { orgId: args.orgId, workspaceId: args.workspaceId, type: "editor.project_created", status: "done", title: `Started an edit: ${start.name}`, detail: `By ${args.userName}` });
    return p;
  }, { timeout: Number(process.env.NELIO_TX_TIMEOUT_MS ?? 20000) });
  return { ok: true, projectId: project.id };
}

/** Bytes the organization stores: uploads that weren't deleted plus finished exports, across its workspaces (D-4S-5). */
export async function orgStorageBytes(client: Db, orgId: string): Promise<number> {
  const [assets, renders] = await Promise.all([
    client.mediaAsset.aggregate({ where: { orgId, deletedAt: null }, _sum: { sizeBytes: true } }),
    client.render.aggregate({ where: { orgId, status: "ready" }, _sum: { sizeBytes: true } }),
  ]);
  return Number(assets._sum.sizeBytes ?? 0) + Number(renders._sum.sizeBytes ?? 0);
}
