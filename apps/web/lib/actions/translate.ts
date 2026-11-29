"use server";

import {
  addGlossaryTerm, db, findWorkspaceFor, glossary, removeGlossaryTerm, renderTranslationVersions, retryTranslationTrack, saveTranslationLine, startTranslation,
  translatableVideo, type WorkspaceSummary,
} from "@nelio/db";
import { EDITOR_FORMATS, LANGUAGES, can, lineFit, type EditorFormat, type TranslationLine } from "@nelio/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, type Session } from "../auth";

type Fail = { ok: false; error: string };

async function authorize(slug: string, permission: "content.edit" | "content.render" = "content.edit"): Promise<{ session: Session; ws: WorkspaceSummary } | Fail> {
  const session = await getSession();
  if (!session || session.user.needsMfa) return { ok: false, error: "Please sign in again." };
  const ws = await findWorkspaceFor(db(), session.actor, slug);
  if (!ws) return { ok: false, error: "You don’t have permission to do that here." };
  const d = can(session.actor, permission, ws);
  if (!d.allowed || d.access === "R" || d.access === "V") return { ok: false, error: "You don’t have permission to translate here." };
  return { session, ws };
}

const uuid = z.string().uuid();
const lang = z.string().refine((l) => l in LANGUAGES);
const base = (slug: string) => `/w/${slug}/translate`;

/** TR-02: the picked video's details, or why it can't be translated. */
export async function videoInfoAction(slug: string, assetId: string) {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(assetId).success) return { ok: false as const, error: "This video was deleted." };
  return translatableVideo(db(), a.ws.workspaceId, assetId);
}

/** TR-02 Start: translates the video's subtitles into the languages (estimate shown and confirmed). */
export async function startTranslationAction(slug: string, assetId: string, languages: string[]): Promise<{ ok: true; jobId: string } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(assetId).success || !z.array(lang).min(1).max(10).safeParse(languages).success) return { ok: false, error: "Pick a video and at least one language." };
  if (!process.env.AI_API_KEY) return { ok: false, error: "Nelio AI isn’t switched on for this deployment yet." };
  const r = await startTranslation(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, assetId, userId: a.session.user.id, userName: a.session.user.fullName, languages });
  if (r.ok) revalidatePath(base(slug));
  return r;
}

/** Retry one language whose translation failed. */
export async function retryTrackAction(slug: string, jobId: string, language: string): Promise<{ ok: true } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(jobId).success || !lang.safeParse(language).success) return { ok: false, error: "This translation was deleted." };
  return retryTranslationTrack(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, jobId, language, userId: a.session.user.id });
}

/** TR-03 Editing a line. */
export async function saveLineAction(slug: string, jobId: string, language: string, key: string, target: string): Promise<{ ok: true; line: TranslationLine } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(jobId).success || !lang.safeParse(language).success) return { ok: false, error: "This translation was deleted." };
  return saveTranslationLine(db(), { workspaceId: a.ws.workspaceId, jobId, language, key: String(key).slice(0, 20), target: String(target) });
}

/** TR-03 "Shorten for me": Nelio AI rewrites the lines that run past their slot. Free (a short request). */
export async function shortenLinesAction(slug: string, jobId: string, language: string, keys: string[]): Promise<{ ok: true; lines: TranslationLine[] } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(jobId).success || !lang.safeParse(language).success) return { ok: false, error: "This translation was deleted." };
  const { isNelioAiConfigured, shortenSubtitle } = await import("../nelio-ai");
  if (!isNelioAiConfigured()) return { ok: false, error: "Nelio AI isn’t switched on for this deployment yet." };
  const track = await db().translationTrack.findFirst({ where: { jobId, workspaceId: a.ws.workspaceId, language }, select: { lines: true } });
  if (!track) return { ok: false, error: "This translation was deleted." };
  const terms = await glossary(db(), a.ws.workspaceId);
  const out: TranslationLine[] = [];
  for (const key of keys.slice(0, 30)) {
    const l = (track.lines as unknown as TranslationLine[]).find((x) => x.key === key);
    if (!l) continue;
    const fit = lineFit(l, language);
    const maxChars = Math.max(8, Math.floor([...l.target].length * (fit.slotMs / Math.max(1, fit.needMs))));
    try {
      const text = await shortenSubtitle({ source: l.source, target: l.target, language, maxChars, keep: terms.map((t) => (t.mode === "keep" ? t.term : t.translations[language] ?? t.term)) });
      const r = await saveTranslationLine(db(), { workspaceId: a.ws.workspaceId, jobId, language, key, target: text });
      if (r.ok) out.push(r.line);
    } catch {
      return out.length ? { ok: true, lines: out } : { ok: false, error: "Nelio AI couldn’t shorten that right now. Try again in a moment." };
    }
  }
  return { ok: true, lines: out };
}

const termSchema = z.object({ term: z.string().trim().min(1).max(60), mode: z.enum(["keep", "fixed"]), translations: z.record(z.string(), z.string().max(60)) });

export async function addTermAction(slug: string, input: z.input<typeof termSchema>): Promise<{ ok: true } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  const p = termSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Type the term to keep." };
  const r = await addGlossaryTerm(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, ...p.data });
  if (r.ok) revalidatePath(base(slug), "layout");
  return r;
}

export async function removeTermAction(slug: string, id: string): Promise<{ ok: true } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  if (!uuid.safeParse(id).success) return { ok: false, error: "That term was already removed." };
  const r = await removeGlossaryTerm(db(), { workspaceId: a.ws.workspaceId, id });
  if (r.ok) revalidatePath(base(slug), "layout");
  return r;
}

/** TR-03 "Render N languages" / TR-04 Retry: each language as a video with its subtitles burned in. */
export async function renderVersionsAction(slug: string, jobId: string, languages: string[], format: EditorFormat = "9:16"): Promise<{ ok: true; count: number } | Fail> {
  const a = await authorize(slug, "content.render");
  if ("ok" in a) return a;
  if (!uuid.safeParse(jobId).success || !z.array(lang).min(1).max(10).safeParse(languages).success || !(format in EDITOR_FORMATS)) return { ok: false, error: "Pick a language to render." };
  const r = await renderTranslationVersions(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, jobId, userId: a.session.user.id, userName: a.session.user.fullName, languages, format });
  if (!r.ok) return r;
  revalidatePath(`${base(slug)}/${jobId}`);
  revalidatePath(`/w/${slug}/exports`);
  return { ok: true, count: r.renders.length };
}
