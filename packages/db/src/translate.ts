import {
  LANGUAGES, RUN_DEADLINE_MINUTES, duration, editorExportEstimate, languageName, pairReady, sourceLines, timelineFrom, translateEstimate,
  type EditorFormat, type ExportSettings, type GlossaryEntry, type TranslationLine, type Word,
} from "@nelio/domain";
import type { Db, Tx } from "./client";
import { editorExportBlock, startEditorRender } from "./editor-export";
import { enqueue, recordActivity, TOPICS } from "./jobs";
import { licenseForAsset } from "./licensing";

/**
 * Nelio Studio Translate, subtitles (TR-01 to TR-04). A job translates one video into several languages: one
 * run (kind "translate") with one step per language, reserved and settled like every run. Each language version
 * is rendered as an Editor project whose captions are the translated lines (D-4S-9).
 */

type Fail = { ok: false; error: string };
const TX = () => ({ timeout: Number(process.env.NELIO_TX_TIMEOUT_MS ?? 20000) });

/** What TR-02 needs to know about a video: its length, language, speakers and whether it can be translated. */
export async function translatableVideo(client: Db, workspaceId: string, assetId: string): Promise<{ ok: true; id: string; name: string; durationMs: number; language: string; speakers: number; lines: number } | Fail> {
  const a = await client.mediaAsset.findFirst({ where: { id: assetId, workspaceId, deletedAt: null }, select: { id: true, filename: true, status: true, durationSec: true, transcript: { select: { words: true, language: true } } } });
  if (!a) return { ok: false, error: "This video was deleted." };
  if (a.status !== "ready") return { ok: false, error: "This video isn’t ready yet." };
  if (await licenseForAsset(client, a.id, { action: "render" })) return { ok: false, error: "Licensed videos can be translated once their licence covers translation. That licence use arrives soon." };
  const words = (a.transcript?.words as unknown as Word[] | undefined) ?? [];
  if (!words.length) return { ok: false, error: "No speech was found in this video, so there’s nothing to translate." };
  return {
    ok: true, id: a.id, name: a.filename.replace(/\.[^.]+$/, ""), durationMs: Math.round((a.durationSec ?? 0) * 1000),
    language: a.transcript?.language ?? "en", speakers: new Set(words.map((w) => w.sp)).size, lines: sourceLines(words).length,
  };
}

/** Starts translating a video into the given languages (subtitles). The estimate was shown and confirmed. */
export async function startTranslation(
  client: Db,
  args: { orgId: string; workspaceId: string; assetId: string; userId: string; userName: string; languages: string[]; now?: Date },
): Promise<{ ok: true; jobId: string } | Fail> {
  const now = args.now ?? new Date();
  const v = await translatableVideo(client, args.workspaceId, args.assetId);
  if (!v.ok) return v;
  const langs = [...new Set(args.languages)].filter((l) => l !== v.language.slice(0, 2));
  if (!langs.length) return { ok: false, error: "Pick at least one language to translate into." };
  if (langs.length > 10) return { ok: false, error: "Pick up to 10 languages at a time." };
  const notReady = langs.find((l) => !LANGUAGES[l] || !pairReady(v.language, l));
  if (notReady) return { ok: false, error: `${languageName(notReady)} isn’t available yet.` };
  const t = await client.transcript.findUniqueOrThrow({ where: { assetId: v.id }, select: { words: true } });
  const lines: TranslationLine[] = sourceLines(t.words as unknown as Word[]).map((l) => ({ ...l, target: "", edited: false }));
  const per = translateEstimate(v.durationMs, 1);

  return client.$transaction(async (tx) => {
    const job = await tx.translationJob.create({
      data: { orgId: args.orgId, workspaceId: args.workspaceId, assetId: v.id, name: v.name, sourceLanguage: v.language, estimatedCredits: per * langs.length, createdById: args.userId },
      select: { id: true },
    });
    const number = (await tx.agentRun.count({ where: { workspaceId: args.workspaceId, kind: "translate" } })) + 1;
    const run = await tx.agentRun.create({
      data: {
        orgId: args.orgId, workspaceId: args.workspaceId, kind: "translate", assetId: v.id, number, trigger: "manual", estimatedCredits: per * langs.length,
        idempotencyKey: `translate:${job.id}`, startedByUserId: args.userId, deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
        steps: { create: langs.map((l, i) => ({ ordinal: i + 1, kind: "translate_lines", title: `Translate into ${languageName(l)}`, estimatedCredits: per, detail: v.name.slice(0, 120) })) },
      },
      select: { id: true, steps: { orderBy: { ordinal: "asc" }, select: { id: true } } },
    });
    await tx.translationJob.update({ where: { id: job.id }, data: { runId: run.id } });
    for (const [i, l] of langs.entries()) {
      await tx.translationTrack.create({ data: { jobId: job.id, workspaceId: args.workspaceId, language: l, lines: lines as object, stepId: run.steps[i]!.id } });
    }
    await recordActivity(tx, { orgId: args.orgId, workspaceId: args.workspaceId, runId: run.id, type: "run.started", status: "queued", title: `Translating ${v.name}`, detail: `${langs.map(languageName).join(", ")} · by ${args.userName}` });
    const first = run.steps[0];
    if (first) await enqueue(tx, TOPICS.stepRun, { stepId: first.id }, `step:${first.id}:1`);
    return { ok: true as const, jobId: job.id };
  }, TX());
}

// ------------------------------------------------------------------ reading

export interface TrackView {
  language: string;
  status: "queued" | "translating" | "ready" | "failed";
  statusText: string | null;
  lines: TranslationLine[];
  editorProjectId: string | null;
  /** The language version's latest export. */
  render: { id: string; status: "queued" | "rendering" | "ready" | "failed" | "canceled"; progress: number | null; estimatedCredits: number; reason: string | null; storageKey: string | null } | null;
}
export interface JobView {
  id: string;
  name: string;
  assetId: string;
  sourceLanguage: string;
  mode: string;
  durationMs: number;
  createdAt: Date;
  tracks: TrackView[];
}

export async function translationJob(client: Db, workspaceId: string, jobId: string): Promise<JobView | null> {
  const j = await client.translationJob.findFirst({ where: { id: jobId, workspaceId, deletedAt: null }, include: { tracks: { orderBy: { createdAt: "asc" } } } });
  if (!j) return null;
  const asset = await client.mediaAsset.findUnique({ where: { id: j.assetId }, select: { durationSec: true } });
  const projectIds = j.tracks.flatMap((t) => (t.editorProjectId ? [t.editorProjectId] : []));
  const renders = projectIds.length ? await client.render.findMany({ where: { editorProjectId: { in: projectIds } }, orderBy: { createdAt: "desc" }, select: { id: true, editorProjectId: true, status: true, runId: true, estimatedCredits: true, statusText: true, storageKey: true } }) : [];
  const steps = renders.filter((r) => r.status === "rendering" && r.runId).length ? await client.runStep.findMany({ where: { runId: { in: renders.flatMap((r) => (r.runId ? [r.runId] : [])) } }, select: { runId: true, detail: true } }) : [];
  return {
    id: j.id, name: j.name, assetId: j.assetId, sourceLanguage: j.sourceLanguage, mode: j.mode, durationMs: Math.round((asset?.durationSec ?? 0) * 1000), createdAt: j.createdAt,
    tracks: j.tracks.map((t) => {
      const r = renders.find((x) => x.editorProjectId === t.editorProjectId) ?? null;
      const pct = r?.status === "rendering" ? Number(/(\d+)%/.exec(steps.find((s) => s.runId === r.runId)?.detail ?? "")?.[1] ?? 0) : null;
      return {
        language: t.language, status: t.status as TrackView["status"], statusText: t.statusText, lines: t.lines as unknown as TranslationLine[], editorProjectId: t.editorProjectId,
        render: r ? { id: r.id, status: r.status, progress: pct, estimatedCredits: r.estimatedCredits, reason: r.statusText, storageKey: r.storageKey } : null,
      };
    }),
  };
}

export async function translationJobs(client: Db, workspaceId: string): Promise<JobView[]> {
  const ids = await client.translationJob.findMany({ where: { workspaceId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true } });
  const out: JobView[] = [];
  for (const { id } of ids) {
    const j = await translationJob(client, workspaceId, id);
    if (j) out.push(j);
  }
  return out;
}

// ------------------------------------------------------------------ editing lines and the glossary

/** TR-03: saves an edited line. An empty translation is refused. */
export async function saveTranslationLine(client: Db, args: { workspaceId: string; jobId: string; language: string; key: string; target: string }): Promise<{ ok: true; line: TranslationLine } | Fail> {
  const text = args.target.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text) return { ok: false, error: "A line can’t be empty." };
  return client.$transaction(async (tx) => {
    const t = await tx.translationTrack.findFirst({ where: { jobId: args.jobId, workspaceId: args.workspaceId, language: args.language }, select: { id: true, status: true, lines: true } });
    if (!t) return { ok: false as const, error: "This translation was deleted." };
    if (t.status !== "ready") return { ok: false as const, error: "This language is still being translated." };
    const lines = t.lines as unknown as TranslationLine[];
    const i = lines.findIndex((l) => l.key === args.key);
    if (i < 0) return { ok: false as const, error: "That line isn’t there any more." };
    lines[i] = { ...lines[i]!, target: text, edited: true };
    await tx.translationTrack.update({ where: { id: t.id }, data: { lines: lines as object } });
    return { ok: true as const, line: lines[i]! };
  }, TX());
}

export async function glossary(client: Db | Tx, workspaceId: string): Promise<(GlossaryEntry & { id: string })[]> {
  const rows = await client.glossaryTerm.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" }, select: { id: true, term: true, mode: true, translations: true } });
  return rows.map((r) => ({ id: r.id, term: r.term, mode: r.mode === "fixed" ? "fixed" : "keep", translations: (r.translations ?? {}) as Record<string, string> }));
}

export async function addGlossaryTerm(client: Db, args: { orgId: string; workspaceId: string; term: string; mode: "keep" | "fixed"; translations: Record<string, string> }): Promise<{ ok: true } | Fail> {
  const term = args.term.trim().slice(0, 60);
  if (!term) return { ok: false, error: "Type the term to keep." };
  const translations = Object.fromEntries(Object.entries(args.translations).filter(([k, v]) => LANGUAGES[k] && v.trim()).map(([k, v]) => [k, v.trim().slice(0, 60)]));
  if (args.mode === "fixed" && !Object.keys(translations).length) return { ok: false, error: "Add how it should be translated." };
  if ((await client.glossaryTerm.count({ where: { workspaceId: args.workspaceId } })) >= 200) return { ok: false, error: "The glossary holds up to 200 terms." };
  await client.glossaryTerm.upsert({
    where: { workspaceId_term: { workspaceId: args.workspaceId, term } },
    create: { orgId: args.orgId, workspaceId: args.workspaceId, term, mode: args.mode, translations },
    update: { mode: args.mode, translations },
  });
  return { ok: true };
}

export async function removeGlossaryTerm(client: Db, args: { workspaceId: string; id: string }): Promise<{ ok: true } | Fail> {
  const r = await client.glossaryTerm.deleteMany({ where: { id: args.id, workspaceId: args.workspaceId } });
  return r.count ? { ok: true } : { ok: false, error: "That term was already removed." };
}

// ------------------------------------------------------------------ language versions (TR-04)

/** Credits to render the ready languages as videos with subtitles burned in. */
export function versionsEstimate(job: JobView, languages: string[]): number {
  return languages.length * editorExportEstimate(job.durationMs);
}

/**
 * Renders each ready language as a video: an Editor project (origin "translation") holding the whole video with
 * the translated lines as captions, exported through the render queue. A language already rendering is skipped.
 */
export async function renderTranslationVersions(
  client: Db,
  args: { orgId: string; workspaceId: string; jobId: string; userId: string; userName: string; languages: string[]; format: EditorFormat },
): Promise<{ ok: true; renders: string[] } | Fail> {
  const job = await translationJob(client, args.workspaceId, args.jobId);
  if (!job) return { ok: false, error: "This translation was deleted." };
  const tracks = job.tracks.filter((t) => args.languages.includes(t.language));
  if (!tracks.length) return { ok: false, error: "Pick a language to render." };
  const notReady = tracks.find((t) => t.status !== "ready");
  if (notReady) return { ok: false, error: `${languageName(notReady.language)} is still being translated.` };
  const renders: string[] = [];
  for (const tr of tracks) {
    if (tr.render && (tr.render.status === "queued" || tr.render.status === "rendering")) continue;
    let t = timelineFrom(job.assetId, 0, job.durationMs, args.format);
    t = { ...t, captions: { ...t.captions, language: tr.language, style: "clean", lines: tr.lines.filter((l) => l.target.trim()).map((l) => ({ s: l.start, e: Math.min(l.end, job.durationMs), text: l.target })) } };
    const name = `${job.name} · ${languageName(tr.language)}`;
    let projectId = tr.editorProjectId;
    let version = 1;
    if (projectId) {
      const p = await client.editorProject.findFirst({ where: { id: projectId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, version: true } });
      if (p) {
        version = p.version + 1;
        await client.$transaction(async (tx) => {
          await tx.editorProject.update({ where: { id: p.id }, data: { timeline: t as object, format: t.format, durationMs: duration(t), version } });
          await tx.editorRevision.create({ data: { projectId: p.id, number: version, timeline: t as object, note: "Translation updated", createdById: args.userId } });
        }, TX());
      } else projectId = null;
    }
    if (!projectId) {
      const p = await client.$transaction(async (tx) => {
        const created = await tx.editorProject.create({
          data: { orgId: args.orgId, workspaceId: args.workspaceId, name, format: t.format, timeline: t as object, durationMs: duration(t), version: 1, coverAssetId: job.assetId, origin: "translation", createdById: args.userId },
          select: { id: true },
        });
        await tx.editorRevision.create({ data: { projectId: created.id, number: 1, timeline: t as object, note: `Translated into ${languageName(tr.language)}`, createdById: args.userId } });
        await tx.translationTrack.update({ where: { jobId_language: { jobId: job.id, language: tr.language } }, data: { editorProjectId: created.id } });
        return created;
      }, TX());
      projectId = p.id;
    }
    const block = await editorExportBlock(client, { orgId: args.orgId, workspaceId: args.workspaceId, projectId });
    if (block) return renders.length ? { ok: true, renders } : block;
    const settings: ExportSettings = { format: args.format, resolution: "1080p", burnCaptions: true };
    const r = await client.$transaction((tx) => startEditorRender(tx, { projectId: projectId!, userId: args.userId, userName: args.userName, settings, baseVersion: version }), TX());
    if (!r.ok) return renders.length ? { ok: true, renders } : r;
    renders.push(r.renderId);
  }
  return { ok: true, renders };
}

/** Translates one failed language again: a new run with one step, estimated and settled like the first. */
export async function retryTranslationTrack(client: Db, args: { orgId: string; workspaceId: string; jobId: string; language: string; userId: string; now?: Date }): Promise<{ ok: true } | Fail> {
  const now = args.now ?? new Date();
  const job = await client.translationJob.findFirst({ where: { id: args.jobId, workspaceId: args.workspaceId, deletedAt: null }, select: { id: true, name: true, assetId: true } });
  if (!job) return { ok: false, error: "This translation was deleted." };
  const track = await client.translationTrack.findFirst({ where: { jobId: job.id, language: args.language }, select: { id: true, status: true } });
  if (!track || track.status !== "failed") return { ok: false, error: "Only a language that failed can be tried again." };
  const asset = await client.mediaAsset.findFirst({ where: { id: job.assetId, deletedAt: null }, select: { durationSec: true } });
  if (!asset) return { ok: false, error: "The video was deleted." };
  const per = translateEstimate(Math.round((asset.durationSec ?? 0) * 1000), 1);
  return client.$transaction(async (tx) => {
    const number = (await tx.agentRun.count({ where: { workspaceId: args.workspaceId, kind: "translate" } })) + 1;
    const run = await tx.agentRun.create({
      data: {
        orgId: args.orgId, workspaceId: args.workspaceId, kind: "translate", assetId: job.assetId, number, trigger: "manual", estimatedCredits: per,
        idempotencyKey: `translate:${job.id}:${args.language}:${now.getTime()}`, startedByUserId: args.userId, deadlineAt: new Date(now.getTime() + RUN_DEADLINE_MINUTES * 60000),
        steps: { create: [{ ordinal: 1, kind: "translate_lines", title: `Translate into ${languageName(args.language)}`, estimatedCredits: per, detail: job.name.slice(0, 120) }] },
      },
      select: { id: true, steps: { select: { id: true } } },
    });
    await tx.translationTrack.update({ where: { id: track.id }, data: { status: "queued", statusText: null, stepId: run.steps[0]!.id } });
    await enqueue(tx, TOPICS.stepRun, { stepId: run.steps[0]!.id }, `step:${run.steps[0]!.id}:1`);
    return { ok: true as const };
  }, TX());
}
