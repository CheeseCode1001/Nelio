"use server";

import {
  acceptAiEdit, aiEditView, createEditorProject, db, editorExportBlock, editorRenderView, findWorkspaceFor, getAiEdit, isStorageConfigured, saveEditorTimeline, signedGetUrl,
  startAiEdit, startEditorRender, undoAiEdit, type AiEditView, type EditorRenderView, type WorkspaceSummary,
} from "@nelio/db";
import { EDITOR_FORMATS, can, duration, editorExportEstimate, isAiEditAction, isExportResolution, parseTimeline, type EditorFormat, type ExportSettings, type Timeline } from "@nelio/domain";
import { baseTimeline, editorAsset, type EditorAsset } from "../editor-workspace";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, type Session } from "../auth";

type Fail = { ok: false; error: string; conflict?: boolean };

async function authorize(slug: string, permission: "content.edit" | "content.render" = "content.edit"): Promise<{ session: Session; ws: WorkspaceSummary } | Fail> {
  const session = await getSession();
  if (!session || session.user.needsMfa) return { ok: false, error: "Please sign in again." };
  const ws = await findWorkspaceFor(db(), session.actor, slug);
  if (!ws) return { ok: false, error: "You don’t have permission to do that here." };
  const d = can(session.actor, permission, ws);
  if (!d.allowed || d.access === "R" || d.access === "V") return { ok: false, error: permission === "content.render" ? "You don’t have permission to export here." : "You don’t have permission to edit here." };
  return { session, ws };
}

const formatSchema = z.enum(Object.keys(EDITOR_FORMATS) as [EditorFormat, ...EditorFormat[]]);
const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("blank"), format: formatSchema.default("9:16") }),
  z.object({ kind: z.literal("asset"), assetId: z.string().uuid() }),
  z.object({ kind: z.literal("clip"), projectId: z.string().uuid() }),
  z.object({ kind: z.literal("export"), renderId: z.string().uuid() }),
  z.object({ kind: z.literal("template"), template: z.string().min(1).max(40), assetId: z.string().uuid().nullable() }),
]);
export type EditorSource = z.input<typeof sourceSchema>;

/** ED-01 "New project" and the "Open in Editor" entry points: creates the project and its first version. */
export async function createEditorProjectAction(slug: string, source: EditorSource): Promise<{ ok: true; projectId: string } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  const parsed = sourceSchema.safeParse(source);
  if (!parsed.success) return { ok: false, error: "Choose what to edit and try again." };
  const r = await createEditorProject(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, userId: a.session.user.id, userName: a.session.user.fullName, source: parsed.data });
  if (!r.ok) return r;
  revalidatePath(`/w/${slug}/editor`);
  return r;
}

// ------------------------------------------------------------------ ED-02 Editor workspace

const uuid = z.string().uuid();
const editorPath = (slug: string, projectId: string) => `/w/${slug}/editor/${projectId}`;

/** Saves the timeline as the next numbered version. A save on an older version is refused as a conflict. */
export async function saveEditorAction(slug: string, projectId: string, baseVersion: number, timeline: Timeline, note?: string | null): Promise<{ ok: true; version: number; savedAt: string; changed: boolean } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(projectId).success || !Number.isInteger(baseVersion)) return { ok: false, error: "This project was deleted." };
  const r = await saveEditorTimeline(db(), { workspaceId: a.ws.workspaceId, projectId, userId: a.session.user.id, baseVersion, timeline, note: note ?? null });
  if (!r.ok) return r;
  if (r.changed) {
    revalidatePath(editorPath(slug, projectId));
    revalidatePath(`/w/${slug}/editor`);
  }
  return { ok: true, version: r.version, savedAt: r.savedAt.toISOString(), changed: r.changed };
}

/** A video picked in the Media panel: its playback URL and transcript, for the preview and captions. */
export async function editorAssetAction(slug: string, assetId: string): Promise<{ ok: true; asset: EditorAsset } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(assetId).success) return { ok: false, error: "This video was deleted." };
  const asset = await editorAsset(a.ws.workspaceId, assetId);
  return asset ? { ok: true, asset } : { ok: false, error: "This video isn’t ready to edit." };
}

/** Versions: the timeline of an earlier version, restored into the editor as unsaved edits. */
export async function revisionTimelineAction(slug: string, projectId: string, number: number): Promise<{ ok: true; timeline: Timeline } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(projectId).success) return { ok: false, error: "This project was deleted." };
  const p = await db().editorProject.findFirst({ where: { id: projectId, workspaceId: a.ws.workspaceId, deletedAt: null }, select: { id: true } });
  if (!p) return { ok: false, error: "This project was deleted." };
  const t = await baseTimeline(p.id, number);
  return t ? { ok: true, timeline: t } : { ok: false, error: "That version isn’t available." };
}

async function view(workspaceId: string, editId: string): Promise<AiEditView | null> {
  const e = await getAiEdit(db(), workspaceId, editId);
  if (!e) return null;
  const row = await db().editorAiEdit.findUnique({ where: { id: e.id }, select: { projectId: true } });
  return aiEditView(e, row ? await baseTimeline(row.projectId, e.baseVersion) : null);
}

/** Starts a Nelio AI edit on the saved version. The editor saves unsaved edits first. */
export async function startAiEditAction(slug: string, projectId: string, action: string, prompt: string | null, baseVersion: number): Promise<{ ok: true; edit: AiEditView } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(projectId).success || !isAiEditAction(action)) return { ok: false, error: "Choose an edit and try again." };
  if (action === "ask") {
    const text = prompt?.trim() ?? "";
    if (text.length < 3 || text.length > 300) return { ok: false, error: "Describe the edit in a few words." };
    if (!process.env.AI_API_KEY) return { ok: false, error: "Nelio AI isn’t switched on for this deployment yet." };
  }
  const r = await startAiEdit(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, projectId, userId: a.session.user.id, userName: a.session.user.fullName, action, prompt, baseVersion });
  if (!r.ok) return r;
  const edit = await view(a.ws.workspaceId, r.editId);
  return edit ? { ok: true, edit } : { ok: false, error: "Nelio AI couldn’t start this edit." };
}

/** Polled while an edit runs. */
export async function aiEditStatusAction(slug: string, editId: string): Promise<{ ok: true; edit: AiEditView } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(editId).success) return { ok: false, error: "This edit isn’t available any more." };
  const edit = await view(a.ws.workspaceId, editId);
  return edit ? { ok: true, edit } : { ok: false, error: "This edit isn’t available any more." };
}

/** Accept edit: the preview becomes the next version. */
export async function acceptAiEditAction(slug: string, projectId: string, editId: string): Promise<{ ok: true; version: number; timeline: Timeline; savedAt: string } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(editId).success) return { ok: false, error: "This preview isn’t available any more." };
  const r = await acceptAiEdit(db(), { workspaceId: a.ws.workspaceId, editId, userId: a.session.user.id });
  if (!r.ok) return r;
  revalidatePath(editorPath(slug, projectId));
  revalidatePath(`/w/${slug}/editor`);
  const t = parseTimeline(r.timeline);
  return { ok: true, version: r.version, timeline: t.ok ? t.timeline : r.timeline, savedAt: new Date().toISOString() };
}

export async function undoAiEditAction(slug: string, editId: string): Promise<{ ok: true } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(editId).success) return { ok: false, error: "This preview isn’t available any more." };
  return undoAiEdit(db(), { workspaceId: a.ws.workspaceId, editId });
}

// ------------------------------------------------------------------ ED-03 Export

/** Opening the Export dialog: the estimate for the saved version and anything that would stop the export. */
export async function exportCheckAction(slug: string, projectId: string): Promise<{ ok: true; estimate: number; block: string | null } | Fail> {
  const a = await authorize(slug, "content.render");
  if ("ok" in a) return a;
  if (!uuid.safeParse(projectId).success) return { ok: false, error: "This project was deleted." };
  const p = await db().editorProject.findFirst({ where: { id: projectId, workspaceId: a.ws.workspaceId, deletedAt: null }, select: { timeline: true } });
  const t = p ? parseTimeline(p.timeline) : null;
  if (!t?.ok) return { ok: false, error: "This project was deleted." };
  const block = await editorExportBlock(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, projectId });
  return { ok: true, estimate: editorExportEstimate(duration(t.timeline)), block: block?.error ?? null };
}

const settingsSchema = z.object({ format: formatSchema, resolution: z.string().refine(isExportResolution), burnCaptions: z.boolean() });

export interface EditorExportView extends EditorRenderView { downloadUrl: string | null }

async function exportView(workspaceId: string, renderId: string, name: string): Promise<EditorExportView | null> {
  const v = await editorRenderView(db(), workspaceId, { id: renderId });
  if (!v) return null;
  const r = v.status === "ready" ? await db().render.findUnique({ where: { id: renderId }, select: { storageKey: true } }) : null;
  const file = `${name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 60) || "edit"}_${v.resolution}.mp4`;
  return { ...v, downloadUrl: r?.storageKey && isStorageConfigured() ? await signedGetUrl(r.storageKey, { expiresIn: 3600, downloadName: file }).catch(() => null) : null };
}

/** Export: queues the saved version through the render queue (the editor saves unsaved edits first). */
export async function startExportAction(slug: string, projectId: string, baseVersion: number, settings: ExportSettings): Promise<{ ok: true; render: EditorExportView } | Fail> {
  const a = await authorize(slug, "content.render");
  if ("ok" in a) return a;
  const parsed = settingsSchema.safeParse(settings);
  if (!uuid.safeParse(projectId).success || !parsed.success) return { ok: false, error: "Check the export settings and try again." };
  const block = await editorExportBlock(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, projectId });
  if (block) return block;
  const r = await db().$transaction((tx) => startEditorRender(tx, { projectId, userId: a.session.user.id, userName: a.session.user.fullName, baseVersion, settings: parsed.data as ExportSettings }), { timeout: Number(process.env.NELIO_TX_TIMEOUT_MS ?? 20000) });
  if (!r.ok) return r;
  revalidatePath(`/w/${slug}/exports`);
  const p = await db().editorProject.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  const view = await exportView(a.ws.workspaceId, r.renderId, p.name);
  return view ? { ok: true, render: view } : { ok: false, error: "The export couldn’t be queued." };
}

/** Polled while an export renders. */
export async function exportStatusAction(slug: string, renderId: string): Promise<{ ok: true; render: EditorExportView } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(renderId).success) return { ok: false, error: "This export isn’t available any more." };
  const r = await db().render.findFirst({ where: { id: renderId, workspaceId: a.ws.workspaceId }, select: { editorProject: { select: { name: true } } } });
  const view = r?.editorProject ? await exportView(a.ws.workspaceId, renderId, r.editorProject.name) : null;
  return view ? { ok: true, render: view } : { ok: false, error: "This export isn’t available any more." };
}
