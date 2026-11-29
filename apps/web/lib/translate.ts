import "server-only";
import { db, glossary, isStorageConfigured, signedGetUrl, storageKeys, translatableVideo, translationJob, translationJobs, versionsEstimate, type JobView } from "@nelio/db";
import { BENCHMARK, LANGUAGES, languageName, pairReady, type GlossaryEntry, type TranslationLine } from "@nelio/domain";

/** TR-01 to TR-04 from real data. */

export type TrackState = "queued" | "translating" | "ready" | "failed" | "rendering" | "rendered" | "render_failed";

export interface TrackRow {
  language: string;
  name: string;
  state: TrackState;
  /** "Rendering 64%", "Failed · refunded", "Ready" … */
  label: string;
  reason: string | null;
  progress: number | null;
  credits: number;
  editorProjectId: string | null;
  downloadUrl: string | null;
}

export interface JobCard {
  id: string;
  name: string;
  mode: string;
  posterUrl: string | null;
  tracks: TrackRow[];
  /** "Translating French", "Rendering Spanish", "Ready to review", "Done". */
  status: string;
}

export function trackRow(t: JobView["tracks"][number]): TrackRow {
  const r = t.render;
  const state: TrackState =
    t.status !== "ready" ? t.status
    : !r ? "ready"
    : r.status === "ready" ? "rendered"
    : r.status === "failed" || r.status === "canceled" ? "render_failed"
    : "rendering";
  const label = { queued: "Waiting", translating: "Translating", failed: "Failed · not charged", ready: "Ready to review", rendering: `Rendering${r?.progress ? ` ${r.progress}%` : ""}`, rendered: "Ready", render_failed: "Failed · refunded" }[state];
  return { language: t.language, name: languageName(t.language), state, label, reason: state === "failed" ? t.statusText : state === "render_failed" ? r?.reason ?? null : null, progress: r?.progress ?? null, credits: r?.estimatedCredits ?? 0, editorProjectId: t.editorProjectId, downloadUrl: null };
}

function jobStatus(rows: TrackRow[]): string {
  const busy = rows.find((r) => r.state === "translating" || r.state === "queued");
  if (busy) return `Translating ${busy.name}`;
  const rendering = rows.find((r) => r.state === "rendering");
  if (rendering) return `Rendering ${rendering.name}`;
  if (rows.some((r) => r.state === "failed" || r.state === "render_failed")) return "One language needs attention";
  if (rows.every((r) => r.state === "rendered")) return "Done";
  return "Ready to review";
}

const poster = async (workspaceId: string, assetId: string) => (isStorageConfigured() ? signedGetUrl(storageKeys.poster(workspaceId, assetId), { expiresIn: 3600 }).catch(() => null) : null);

export async function loadTranslateHome(workspaceId: string): Promise<{ jobs: JobCard[]; languagesReady: number }> {
  const jobs = await translationJobs(db(), workspaceId);
  return {
    jobs: await Promise.all(jobs.map(async (j) => {
      const tracks = j.tracks.map(trackRow);
      return { id: j.id, name: j.name, mode: j.mode, posterUrl: await poster(workspaceId, j.assetId), tracks, status: jobStatus(tracks) };
    })),
    languagesReady: readyLanguages("en").length,
  };
}

/** Languages a video in `from` can be translated into today (pair passed the benchmark), then the rest. */
export function readyLanguages(from: string): string[] {
  return Object.keys(LANGUAGES).filter((l) => l !== from.slice(0, 2) && pairReady(from, l));
}

export interface NewTranslationData {
  videos: { id: string; title: string; durationMs: number; posterUrl: string | null }[];
  video: { id: string; name: string; durationMs: number; language: string; speakers: number; posterUrl: string | null } | null;
  /** Why the picked video can't be translated. */
  videoError: string | null;
  languages: { code: string; name: string; ready: boolean }[];
}

export async function loadNewTranslation(workspaceId: string, assetId: string | null): Promise<NewTranslationData> {
  const client = db();
  const rows = await client.mediaAsset.findMany({ where: { workspaceId, deletedAt: null, status: "ready", contentType: { startsWith: "video/" }, transcript: { isNot: null } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, filename: true, durationSec: true } });
  const videos = await Promise.all(rows.map(async (a) => ({ id: a.id, title: a.filename.replace(/\.[^.]+$/, ""), durationMs: Math.round((a.durationSec ?? 0) * 1000), posterUrl: await poster(workspaceId, a.id) })));
  const pick = assetId ?? videos[0]?.id ?? null;
  const v = pick ? await translatableVideo(client, workspaceId, pick) : null;
  const from = v?.ok ? v.language : "en";
  return {
    videos,
    video: v?.ok ? { id: v.id, name: v.name, durationMs: v.durationMs, language: v.language, speakers: v.speakers, posterUrl: await poster(workspaceId, v.id) } : null,
    videoError: v && !v.ok ? v.error : null,
    languages: Object.keys(LANGUAGES).filter((l) => l !== from.slice(0, 2)).map((l) => ({ code: l, name: languageName(l), ready: pairReady(from, l) })).sort((a, b) => Number(b.ready) - Number(a.ready)),
  };
}

export interface ScriptData {
  job: { id: string; name: string; sourceLanguage: string; durationMs: number };
  tracks: { language: string; name: string; state: TrackState; reason: string | null; lines: TranslationLine[] }[];
  glossary: (GlossaryEntry & { id: string })[];
  renderEstimate: number;
}

export async function loadScript(workspaceId: string, jobId: string): Promise<ScriptData | null> {
  const client = db();
  const j = await translationJob(client, workspaceId, jobId);
  if (!j) return null;
  return {
    job: { id: j.id, name: j.name, sourceLanguage: j.sourceLanguage, durationMs: j.durationMs },
    tracks: j.tracks.map((t) => ({ language: t.language, name: languageName(t.language), state: trackRow(t).state, reason: trackRow(t).reason, lines: t.lines })),
    glossary: await glossary(client, workspaceId),
    renderEstimate: versionsEstimate(j, j.tracks.map((t) => t.language)) / Math.max(1, j.tracks.length),
  };
}

export interface VersionsData {
  job: { id: string; name: string; assetId: string; sourceLanguage: string; durationMs: number; posterUrl: string | null };
  tracks: (TrackRow & { firstLine: string | null; srtHref: string })[];
  renderEstimate: number;
}

export async function loadVersions(workspaceId: string, jobId: string, base: string): Promise<VersionsData | null> {
  const client = db();
  const j = await translationJob(client, workspaceId, jobId);
  if (!j) return null;
  const tracks = await Promise.all(j.tracks.map(async (t) => {
    const row = trackRow(t);
    const file = `${j.name.replace(/[^A-Za-z0-9_ -]+/g, "").trim().replace(/ +/g, "_").slice(0, 50) || "video"}_${t.language}.mp4`;
    const downloadUrl = row.state === "rendered" && t.render?.storageKey && isStorageConfigured() ? await signedGetUrl(t.render.storageKey, { expiresIn: 3600, downloadName: file }).catch(() => null) : null;
    return { ...row, downloadUrl, firstLine: t.lines.find((l) => l.target.trim())?.target ?? null, srtHref: `${base}/${j.id}/subtitles/${t.language}` };
  }));
  return {
    job: { id: j.id, name: j.name, assetId: j.assetId, sourceLanguage: j.sourceLanguage, durationMs: j.durationMs, posterUrl: await poster(workspaceId, j.assetId) },
    tracks,
    renderEstimate: versionsEstimate(j, ["x"]),
  };
}

export const benchmarkFixture = () => BENCHMARK.fixture;
