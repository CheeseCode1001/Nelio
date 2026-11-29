/**
 * End-to-end check of Milestone 4S slice 5 (Translate subtitles) against the real database, storage, Nelio AI and
 * FFmpeg: the fixture video is translated into French and Spanish through the worker (credits reserved and
 * settled), the glossary is kept, a line is edited, the French version is rendered with its subtitles burned in
 * (a frame is saved for a look), the .srt file is built, languages that haven't passed the benchmark are refused,
 * and a failed language can be tried again. Hides its test records afterwards.
 * Usage: pnpm --filter @nelio/worker-node check:translate
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addGlossaryTerm, db, deleteObject, putObject, renderTranslationVersions, retryTranslationTrack, saveTranslationLine, signedGetUrl, startTranslation, storageKeys, translationJob,
} from "@nelio/db";
import { buildSrt, glossaryMisses, tooLong, type Word } from "@nelio/domain";
import { ffmpeg, probe } from "../src/ffmpeg";
import { processStep } from "../src/steps";

let failures = 0;
const show = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x))?.slice(0, 400);
const check = (label: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${show(got)})`}`);
  if (!ok) failures++;
};
const tag = `zz-tr-${Date.now().toString(36)}`;
const client = db();
const user = randomUUID();
const orgIds: string[] = [];
const keys: string[] = [];
const frames = join(tmpdir(), `nelio-translate-check-${Date.now().toString(36)}`);
let wsId = "";
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

/** Runs queued steps of a run here. The workspace stays paused so a deployed worker only parks them. */
async function runSteps(runId: string): Promise<string[]> {
  const notes: string[] = [];
  for (let n = 0; n < 6; n++) {
    const step = await client.runStep.findFirst({ where: { runId, status: { in: ["queued", "paused"] } }, orderBy: { ordinal: "asc" } });
    if (!step) break;
    for (let i = 0; i < 12; i++) {
      const ob = await client.outboxEvent.findFirst({ where: { payload: { path: ["stepId"], equals: step.id } }, select: { dispatchedAt: true } });
      const st = await client.runStep.findUniqueOrThrow({ where: { id: step.id }, select: { status: true } });
      if (st.status !== "queued" || (i >= 6 && !ob?.dispatchedAt)) break;
      await sleep(500);
    }
    await client.runStep.update({ where: { id: step.id }, data: { status: "queued" } });
    await client.agentRun.update({ where: { id: runId }, data: { status: "queued" } });
    await client.workspace.update({ where: { id: wsId }, data: { pausedAt: null } });
    try {
      const t0 = Date.now();
      const note = await processStep(step.id);
      console.log(`      ${step.kind} (${step.title}): ${note} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      notes.push(note);
      if (note !== "done") break;
    } finally {
      await client.workspace.update({ where: { id: wsId }, data: { pausedAt: new Date() } });
    }
  }
  return notes;
}

try {
  await mkdir(frames, { recursive: true });
  await client.user.create({ data: { id: user, email: `${tag}@nelio-test.invalid`, fullName: "Translate Check" } });
  const org = await client.organization.create({ data: { name: tag, slug: tag, accountType: "creator", plan: "creator_pro" } });
  orgIds.push(org.id);
  await client.organizationMembership.create({ data: { orgId: org.id, userId: user, role: "owner" } });
  const ws = await client.workspace.create({ data: { orgId: org.id, name: tag, slug: tag, pausedAt: new Date() } });
  wsId = ws.id;

  const file = await readFile(new URL("../fixtures/budgeting_talk.mp4", import.meta.url));
  const asset = await client.mediaAsset.create({ data: { orgId: org.id, workspaceId: ws.id, filename: "budgeting_talk.mp4", contentType: "video/mp4", sizeBytes: BigInt(file.length), durationSec: 76, storageKey: `pending/${randomUUID()}`, status: "ready", rights: "own", rightsRef: "r-tr", uploadedByUserId: user } });
  const key = storageKeys.source(ws.id, asset.id, "mp4");
  keys.push(key);
  await client.mediaAsset.update({ where: { id: asset.id }, data: { storageKey: key } });
  await putObject(key, file, "video/mp4");
  const script = (await readFile(new URL("../fixtures/script.txt", import.meta.url), "utf8")).split(/\s+/).filter(Boolean);
  const words: Word[] = script.map((w, i) => ({ w, s: Math.round((i * 76_000) / script.length), e: Math.round(((i + 0.85) * 76_000) / script.length), sp: 0 }));
  await client.transcript.create({ data: { assetId: asset.id, workspaceId: ws.id, language: "en", quality: "balanced", words: words as object } });
  check("the glossary takes a term", (await addGlossaryTerm(client, { orgId: org.id, workspaceId: ws.id, term: "naira", mode: "keep", translations: {} })).ok);

  // --- Gates.
  const yo = await startTranslation(client, { orgId: org.id, workspaceId: ws.id, assetId: asset.id, userId: user, userName: "Check", languages: ["yo"] });
  check("a language that hasn't passed the benchmark is refused", !yo.ok && /Yoruba isn’t available yet/.test(yo.error), yo);
  const none = await startTranslation(client, { orgId: org.id, workspaceId: ws.id, assetId: asset.id, userId: user, userName: "Check", languages: ["en"] });
  check("translating into the video's own language is refused", !none.ok, none);

  // --- Translate into French and Spanish.
  const started = await startTranslation(client, { orgId: org.id, workspaceId: ws.id, assetId: asset.id, userId: user, userName: "Check", languages: ["fr", "es"] });
  if (!started.ok) throw new Error(started.error);
  const jobRow = await client.translationJob.findUniqueOrThrow({ where: { id: started.jobId } });
  check("one run with a step per language, 2 credits each", (await client.runStep.count({ where: { runId: jobRow.runId! } })) === 2 && jobRow.estimatedCredits === 4, jobRow.estimatedCredits);
  const notes = await runSteps(jobRow.runId!);
  check("both languages translate", notes.length === 2 && notes.every((n) => n === "done"), notes);
  let job = await translationJob(client, ws.id, started.jobId);
  const fr = job!.tracks.find((t) => t.language === "fr")!;
  const es = job!.tracks.find((t) => t.language === "es")!;
  check("every line has a French and a Spanish translation", fr.status === "ready" && es.status === "ready" && fr.lines.every((l) => l.target.trim()) && es.lines.every((l) => l.target.trim()), { fr: fr.status, es: es.status });
  const glossary = [{ term: "naira", mode: "keep" as const, translations: {} }];
  check("the glossary term is kept in both", fr.lines.every((l) => !glossaryMisses(l, glossary, "fr").length) && es.lines.every((l) => !glossaryMisses(l, glossary, "es").length), fr.lines.find((l) => /naira/i.test(l.source))?.target);
  const long = fr.lines.filter((l) => tooLong(l, "fr")).length;
  check("almost every French line fits its timing", long <= Math.ceil(fr.lines.length * 0.1), long);
  console.log(`      FR: “${fr.lines[0]!.source}” → “${fr.lines[0]!.target}”`);
  console.log(`      ES: “${es.lines[1]!.source}” → “${es.lines[1]!.target}”`);
  const spend = await client.agentSpend.findMany({ where: { runId: jobRow.runId! }, select: { kind: true, credits: true } });
  const sum = (k: string) => spend.filter((s) => s.kind === k).reduce((n, s) => n + s.credits, 0);
  check("credits reserved and settled (2 per language)", sum("reserve") === 4 && sum("settle") === 4, spend);

  // --- Edit a line.
  const edit = await saveTranslationLine(client, { workspaceId: ws.id, jobId: started.jobId, language: "fr", key: fr.lines[0]!.key, target: "Bon, arrêtez de faire votre budget comme ça." });
  check("a line can be edited", edit.ok && edit.line.edited);
  check("an empty line is refused", !(await saveTranslationLine(client, { workspaceId: ws.id, jobId: started.jobId, language: "fr", key: fr.lines[0]!.key, target: "  " })).ok);

  // --- The subtitle file.
  job = await translationJob(client, ws.id, started.jobId);
  const srt = buildSrt(job!.tracks.find((t) => t.language === "fr")!.lines);
  check("the .srt file starts with the edited line", srt.startsWith("1\n00:00:00,000 --> ") && srt.includes("Bon, arrêtez de faire votre budget comme ça."), srt.slice(0, 120));

  // --- Render the French version with subtitles burned in.
  const rendered = await renderTranslationVersions(client, { orgId: org.id, workspaceId: ws.id, jobId: started.jobId, userId: user, userName: "Check", languages: ["fr"], format: "9:16" });
  check("the French version is queued as an Editor export", rendered.ok && rendered.renders.length === 1, rendered);
  if (rendered.ok && rendered.renders[0]) {
    const r0 = await client.render.findUniqueOrThrow({ where: { id: rendered.renders[0] } });
    await runSteps(r0.runId!);
    const r1 = await client.render.findUniqueOrThrow({ where: { id: r0.id }, include: { editorProject: { select: { origin: true, name: true } } } });
    check("it renders", r1.status === "ready" && Boolean(r1.storageKey), { s: r1.status, t: r1.statusText });
    check("the project is a translation (ED-01 shows it as Translated)", r1.editorProject?.origin === "translation" && r1.editorProject.name === "budgeting_talk · French", r1.editorProject);
    if (r1.storageKey) {
      keys.push(r1.storageKey);
      const url = await signedGetUrl(r1.storageKey, { expiresIn: 900 });
      const p = await probe(url);
      check("the French video is 76 s, 1080 × 1920, with sound", Math.abs(p.durationSec - 76) < 0.5 && p.width === 1080 && p.height === 1920 && p.hasAudio, p);
      await ffmpeg(["-ss", "1", "-i", url, "-frames:v", "1", "-y", join(frames, "fr-1s.png")], new AbortController().signal);
      await ffmpeg(["-ss", "20", "-i", url, "-frames:v", "1", "-y", join(frames, "fr-20s.png")], new AbortController().signal);
      console.log(`      frames saved in ${frames}`);
    }
    const again = await renderTranslationVersions(client, { orgId: org.id, workspaceId: ws.id, jobId: started.jobId, userId: user, userName: "Check", languages: ["fr"], format: "9:16" });
    const p2 = again.ok ? await client.render.findUniqueOrThrow({ where: { id: again.renders[0]! }, select: { editorProjectId: true } }) : null;
    check("rendering again reuses the same project (a new version)", p2?.editorProjectId === r1.editorProjectId, again);
    if (again.ok) await client.render.updateMany({ where: { id: { in: again.renders } }, data: { status: "canceled" } });
  }

  // --- A failed language and Try again.
  const s2 = await startTranslation(client, { orgId: org.id, workspaceId: ws.id, assetId: asset.id, userId: user, userName: "Check", languages: ["de"] });
  if (s2.ok) {
    const j2 = await client.translationJob.findUniqueOrThrow({ where: { id: s2.jobId } });
    await client.mediaAsset.update({ where: { id: asset.id }, data: { deletedAt: new Date() } });
    const n2 = await runSteps(j2.runId!);
    const t2 = (await translationJob(client, ws.id, s2.jobId))?.tracks[0];
    check("a language whose video went away fails, uncharged", n2[0]?.startsWith("blocked") === true && t2?.status === "failed", { n2, t2: t2?.status });
    await client.mediaAsset.update({ where: { id: asset.id }, data: { deletedAt: null } });
    const retry = await retryTranslationTrack(client, { orgId: org.id, workspaceId: ws.id, jobId: s2.jobId, language: "de", userId: user });
    const trackRow = await client.translationTrack.findFirstOrThrow({ where: { jobId: s2.jobId } });
    const step = trackRow.stepId ? await client.runStep.findUniqueOrThrow({ where: { id: trackRow.stepId } }) : null;
    const n3 = step ? await runSteps(step.runId) : [];
    const t3 = (await translationJob(client, ws.id, s2.jobId))?.tracks[0];
    check("Try again translates it", retry.ok && n3[0] === "done" && t3?.status === "ready" && t3.lines.every((l) => l.target), { retry, n3, s: t3?.status });
  }
} catch (e) {
  failures++;
  console.log("FAIL  unexpected error:", e instanceof Error ? e.message.replace(/(postgres(ql)?|rediss?|https?):\/\/\S+/g, "[url]").slice(0, 600) : e);
} finally {
  for (const k of keys) await deleteObject(k).catch(() => {});
  for (const orgId of orgIds) {
    await client.translationJob.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.editorProject.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.mediaAsset.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.workspace.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.organization.update({ where: { id: orgId }, data: { deletedAt: new Date() } }).catch(() => {});
  }
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll translate checks passed");
  await client.$disconnect();
  process.exit(failures ? 1 : 0);
}
