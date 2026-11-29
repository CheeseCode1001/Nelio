import "server-only";
import { aiEditView, currentAiEdit, db, editorRenderView, isStorageConfigured, signedGetUrl, storageKeys, transcriptsFor, type AiEditView } from "@nelio/db";
import type { EditorExportView } from "@/lib/actions/editor";
import { aiEditEstimate, assetIds, duration, parseTimeline, type Timeline, type Word } from "@nelio/domain";

/** A video the timeline can use: its signed URLs and transcript ([startMs, endMs, word]). */
export interface EditorAsset {
  id: string;
  title: string;
  durationMs: number;
  videoUrl: string | null;
  posterUrl: string | null;
  words: [number, number, string][];
}

export interface EditorRevisionRow { number: number; note: string | null; by: string; when: string }

export interface EditorWorkspaceData {
  project: { id: string; name: string; version: number; savedAt: string; timeline: Timeline };
  assets: Record<string, EditorAsset>;
  /** Ready videos in the workspace for the Media panel (newest first). */
  library: { id: string; title: string; durationMs: number; posterUrl: string | null }[];
  revisions: EditorRevisionRow[];
  aiEdit: AiEditView | null;
  /** Whether "Ask Nelio AI" can run on this deployment (the instant tools always can). */
  aiConfigured: boolean;
  /** Credits one "Ask Nelio AI" request is estimated at, for the current length. */
  askEstimate: number;
  /** Brand kit colours for text (first kit first). */
  colours: string[];
  canEdit: boolean;
  timezone: string;
  /** The latest export when it is still running or finished in the last 15 minutes (ED-03 notice). */
  exportRender: EditorExportView | null;
}

const titleOf = (filename: string) => filename.replace(/\.[^.]+$/, "");
const compact = (w: Word[] | undefined): [number, number, string][] => (w ?? []).map((x) => [x.s, x.e, x.w]);

/** One video for the timeline, with signed URLs (3 hours) and its words. Null if it isn't usable here. */
export async function editorAsset(workspaceId: string, assetId: string): Promise<EditorAsset | null> {
  const client = db();
  const a = await client.mediaAsset.findFirst({ where: { id: assetId, workspaceId, deletedAt: null, status: "ready" }, select: { id: true, filename: true, durationSec: true, storageKey: true } });
  if (!a) return null;
  const { words } = await transcriptsFor(client, workspaceId, [a.id]);
  const storage = isStorageConfigured();
  return {
    id: a.id,
    title: titleOf(a.filename),
    durationMs: Math.round((a.durationSec ?? 0) * 1000),
    videoUrl: storage ? await signedGetUrl(a.storageKey, { expiresIn: 3 * 3600 }).catch(() => null) : null,
    posterUrl: storage ? await signedGetUrl(storageKeys.poster(workspaceId, a.id), { expiresIn: 3 * 3600 }).catch(() => null) : null,
    words: compact(words[a.id]),
  };
}

/** The timeline of the version an edit started from, to describe its preview ("0:42 → 0:30"). */
export async function baseTimeline(projectId: string, version: number): Promise<Timeline | null> {
  const r = await db().editorRevision.findUnique({ where: { projectId_number: { projectId, number: version } }, select: { timeline: true } });
  const t = r ? parseTimeline(r.timeline) : null;
  return t?.ok ? t.timeline : null;
}

/** ED-02 from real data. Null when the project isn't in this workspace. */
export async function loadEditorWorkspace(workspaceId: string, projectId: string, canEdit: boolean): Promise<EditorWorkspaceData | null> {
  const client = db();
  const p = await client.editorProject.findFirst({ where: { id: projectId, workspaceId, deletedAt: null }, select: { id: true, name: true, version: true, timeline: true, updatedAt: true } });
  if (!p) return null;
  const parsed = parseTimeline(p.timeline);
  if (!parsed.ok) return null;
  const t = parsed.timeline;
  const storage = isStorageConfigured();
  const [ws, revisions, library, kits, edit] = await Promise.all([
    client.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } }),
    client.editorRevision.findMany({ where: { projectId: p.id }, orderBy: { number: "desc" }, take: 30, select: { number: true, note: true, createdAt: true, createdById: true } }),
    client.mediaAsset.findMany({ where: { workspaceId, deletedAt: null, status: "ready", contentType: { startsWith: "video/" } }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, filename: true, durationSec: true } }),
    client.brandKit.findMany({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { accent: true, colours: true } }),
    currentAiEdit(client, workspaceId, p.id),
  ]);
  const people = await client.user.findMany({ where: { id: { in: [...new Set(revisions.map((r) => r.createdById))] } }, select: { id: true, fullName: true } });
  const name = new Map(people.map((u) => [u.id, u.fullName]));
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: ws.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

  const assets: Record<string, EditorAsset> = {};
  for (const id of assetIds(t)) {
    const a = await editorAsset(workspaceId, id);
    if (a) assets[id] = a;
  }
  const base = edit ? (edit.baseVersion === p.version ? t : await baseTimeline(p.id, edit.baseVersion)) : null;
  const colours = [...new Set(kits.flatMap((k) => [...k.colours, k.accent]).filter((c) => /^#[0-9A-Fa-f]{6}$/.test(c)))].slice(0, 6);

  return {
    project: { id: p.id, name: p.name, version: p.version, savedAt: p.updatedAt.toISOString(), timeline: t },
    assets,
    library: await Promise.all(library.map(async (a) => ({
      id: a.id,
      title: titleOf(a.filename),
      durationMs: Math.round((a.durationSec ?? 0) * 1000),
      posterUrl: storage ? await signedGetUrl(storageKeys.poster(workspaceId, a.id), { expiresIn: 3 * 3600 }).catch(() => null) : null,
    }))),
    revisions: revisions.map((r) => ({ number: r.number, note: r.note, by: name.get(r.createdById) ?? "Someone", when: fmt(r.createdAt) })),
    aiEdit: edit ? aiEditView(edit, base) : null,
    aiConfigured: Boolean(process.env.AI_API_KEY),
    askEstimate: aiEditEstimate(duration(t)),
    colours: colours.length ? colours : ["#FFFFFF", "#FFD43B", "#B6F24A", "#FF7CCB"],
    canEdit,
    timezone: ws.timezone,
    exportRender: await latestExport(workspaceId, p.id, p.name),
  };
}

/** The project's latest export, if it is running or finished in the last 15 minutes. */
async function latestExport(workspaceId: string, projectId: string, name: string): Promise<EditorExportView | null> {
  const v = await editorRenderView(db(), workspaceId, { projectId });
  if (!v) return null;
  const recent = v.finishedAt && Date.now() - Date.parse(v.finishedAt) < 15 * 60_000;
  if (v.status !== "queued" && v.status !== "rendering" && !(recent && v.status === "ready")) return null;
  const r = v.status === "ready" ? await db().render.findUnique({ where: { id: v.id }, select: { storageKey: true } }) : null;
  const file = `${name.replace(/[^A-Za-z0-9_ -]+/g, "").trim().replace(/ +/g, "_").slice(0, 60) || "edit"}_${v.resolution}.mp4`;
  return { ...v, downloadUrl: r?.storageKey && isStorageConfigured() ? await signedGetUrl(r.storageKey, { expiresIn: 3600, downloadName: file }).catch(() => null) : null };
}
