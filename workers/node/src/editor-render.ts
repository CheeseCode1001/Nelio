import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { db, licenseForAsset, putObject, signedGetUrl, storageKeys, transcriptsFor } from "@nelio/db";
import {
  assetIds, buildEditorAss, clipDuration, cropFor, duration, editorExportEstimate, exportSize, isExportResolution, mainPositions, parseTimeline, timelineWords,
  type EditorFormat, type ExportSettings, type MediaClip, type Timeline,
} from "@nelio/domain";
import { ffmpeg, probe, progressSeconds, withTempDir } from "./ffmpeg";
import { CAPTION_FONT, captionFontFile } from "./render";
import { RetryableStepError, type StepHandler } from "./step-types";

/**
 * ED-03 Export: renders an Editor timeline with FFmpeg. The video track is cut, speed-changed, cropped to the
 * format and joined; picture-in-picture clips are laid over it; voice and music are mixed in; captions, the
 * hook and text are burned in from an ASS file with the bundled font. Everything else stays as edited.
 */

export interface SourceInfo { url: string; width: number; height: number; hasAudio: boolean }

const sec = (ms: number) => (Math.max(0, ms) / 1000).toFixed(3);
/** atempo takes 0.5–2 per stage; chain stages for 0.25 or 4. */
function atempo(speed: number): string {
  if (speed === 1) return "";
  const parts: string[] = [];
  let s = speed;
  while (s > 2) { parts.push("atempo=2"); s /= 2; }
  while (s < 0.5) { parts.push("atempo=0.5"); s /= 0.5; }
  parts.push(`atempo=${s.toFixed(4)}`);
  return `,${parts.join(",")}`;
}

/**
 * The FFmpeg inputs and filter graph for a timeline. Pure, so it can be checked without running FFmpeg.
 * Inputs are seeked and cut on the way in (`-ss`/`-t` per clip), so every stream starts at 0.
 */
export function editorGraph(t: Timeline, sources: Record<string, SourceInfo>, o: { format: EditorFormat; width: number; height: number; assFile: string | null; fontsDir: string }): { inputs: string[]; graph: string; durationMs: number } {
  const { width: W, height: H } = o;
  const inputs: string[] = [];
  const parts: string[] = [];
  const add = (c: MediaClip) => {
    const s = sources[c.assetId];
    if (!s) throw new Error("A clip’s source file is missing.");
    // Several clips can read the same stored file at once; reconnect if a read drops.
    if (/^https?:/.test(s.url)) inputs.push("-reconnect", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "4");
    inputs.push("-ss", sec(c.inMs), "-t", sec(c.outMs - c.inMs), "-i", s.url);
    return { index: inputs.filter((x) => x === "-i").length - 1, s };
  };
  const total = duration(t);
  const muted = (k: string) => Boolean(t.tracks.find((x) => x.kind === k)?.muted);

  // Video track.
  const main = mainPositions(t);
  if (!main.length) throw new Error("Nothing on the video track.");
  const segs: string[] = [];
  main.forEach((p, i) => {
    const c = p.clip;
    const { index, s } = add(c);
    const len = (p.endMs - p.startMs) / 1000;
    const crop = cropFor(s.width, s.height, o.format);
    const fx: string[] = [`setpts=(PTS-STARTPTS)/${c.speed}`, `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`, `scale=${W}:${H}:flags=lanczos`, "setsar=1", "fps=30", "format=yuv420p"];
    if (c.adjust) fx.push(`eq=brightness=${c.adjust.brightness.toFixed(2)}:contrast=${c.adjust.contrast.toFixed(2)}:saturation=${c.adjust.saturation.toFixed(2)}`);
    // Fade: a dip through black, half on each side of the cut, so the length doesn't change.
    const fadeIn = c.transitionIn?.type === "fade" && i > 0 ? c.transitionIn.ms / 2000 : 0;
    const next = main[i + 1]?.clip;
    const fadeOut = next?.transitionIn?.type === "fade" ? next.transitionIn.ms / 2000 : 0;
    if (fadeIn) fx.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
    if (fadeOut) fx.push(`fade=t=out:st=${Math.max(0, len - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`);
    fx.push(`trim=duration=${len.toFixed(3)}`);
    parts.push(`[${index}:v]${fx.join(",")}[v${i}]`);
    const vol = muted("video") ? 0 : c.volume / 100;
    const afx = [`asetpts=PTS-STARTPTS${atempo(c.speed)}`, `volume=${vol.toFixed(2)}`];
    if (t.enhanceVoice) afx.push("afftdn=nf=-25", "highpass=f=80");
    if (c.fadeInMs) afx.push(`afade=t=in:st=0:d=${sec(Math.min(c.fadeInMs, len * 1000))}`);
    if (c.fadeOutMs) afx.push(`afade=t=out:st=${Math.max(0, len - c.fadeOutMs / 1000).toFixed(3)}:d=${sec(c.fadeOutMs)}`);
    afx.push("aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo", `apad`, `atrim=duration=${len.toFixed(3)}`);
    parts.push(s.hasAudio ? `[${index}:a]${afx.join(",")}[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${len.toFixed(3)}[a${i}]`);
    segs.push(`[v${i}][a${i}]`);
  });
  const mainMs = main.at(-1)!.endMs;
  parts.push(`${segs.join("")}concat=n=${main.length}:v=1:a=1[vcat][acat]`);
  // Text or audio past the last video clip: hold the last frame and pad the sound.
  const extra = Math.max(0, total - mainMs) / 1000;
  parts.push(extra > 0 ? `[vcat]tpad=stop_mode=clone:stop_duration=${extra.toFixed(3)}[vbase]` : `[vcat]null[vbase]`);
  parts.push(`[acat]apad=whole_dur=${(total / 1000).toFixed(3)}[abase]`);

  // Picture in picture.
  let cur = "vbase";
  const mix: string[] = ["[abase]"];
  const overlay = t.tracks.find((x) => x.kind === "overlay")?.clips ?? [];
  overlay.forEach((c, i) => {
    if (c.kind !== "media") return;
    const { index, s } = add(c);
    const b = c.box ?? { x: 0.6, y: 0.06, w: 0.34, h: 0.24 };
    const bw = Math.max(2, Math.round((b.w * W) / 2) * 2), bh = Math.max(2, Math.round((b.h * H) / 2) * 2);
    const at = c.atMs / 1000, end = (c.atMs + clipDuration(c)) / 1000;
    parts.push(`[${index}:v]setpts=(PTS-STARTPTS)/${c.speed}+${at.toFixed(3)}/TB,scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},setsar=1[o${i}]`);
    parts.push(`[${cur}][o${i}]overlay=${Math.round(b.x * W)}:${Math.round(b.y * H)}:enable='between(t,${at.toFixed(3)},${end.toFixed(3)})':eof_action=pass[ov${i}]`);
    cur = `ov${i}`;
    if (s.hasAudio && c.volume > 0 && !muted("overlay")) {
      const d = Math.round(c.atMs);
      parts.push(`[${index}:a]asetpts=PTS-STARTPTS${atempo(c.speed)},volume=${(c.volume / 100).toFixed(2)},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${d}|${d}[oa${i}]`);
      mix.push(`[oa${i}]`);
    }
  });

  // Voice and music.
  for (const kind of ["voice", "music"] as const) {
    if (muted(kind)) continue;
    (t.tracks.find((x) => x.kind === kind)?.clips ?? []).forEach((c, i) => {
      if (c.kind !== "media") return;
      const { index, s } = add(c);
      if (!s.hasAudio) return;
      const d = Math.round(c.atMs);
      const len = clipDuration(c) / 1000;
      const fx = [`asetpts=PTS-STARTPTS${atempo(c.speed)}`, `volume=${(c.volume / 100).toFixed(2)}`];
      if (kind === "voice" && t.enhanceVoice) fx.push("afftdn=nf=-25", "highpass=f=80");
      if (c.fadeInMs) fx.push(`afade=t=in:st=0:d=${sec(c.fadeInMs)}`);
      if (c.fadeOutMs) fx.push(`afade=t=out:st=${Math.max(0, len - c.fadeOutMs / 1000).toFixed(3)}:d=${sec(c.fadeOutMs)}`);
      fx.push("aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo", `adelay=${d}|${d}`);
      parts.push(`[${index}:a]${fx.join(",")}[${kind[0]}${i}]`);
      mix.push(`[${kind[0]}${i}]`);
    });
  }
  const level = t.enhanceVoice ? ",loudnorm=I=-16:TP=-1.5:LRA=11" : "";
  parts.push(mix.length > 1 ? `${mix.join("")}amix=inputs=${mix.length}:normalize=0:duration=first${level},atrim=duration=${(total / 1000).toFixed(3)}[aout]` : `[abase]anull${level},atrim=duration=${(total / 1000).toFixed(3)}[aout]`);
  parts.push(o.assFile ? `[${cur}]subtitles=${o.assFile}:fontsdir=${o.fontsDir},trim=duration=${(total / 1000).toFixed(3)}[vout]` : `[${cur}]trim=duration=${(total / 1000).toFixed(3)}[vout]`);
  return { inputs, graph: parts.join(";\n"), durationMs: total };
}

const renderEdit: StepHandler = async (ctx) => {
  if (!ctx.run.renderId) return { status: "blocked", reason: "missing", text: "This export was deleted." };
  const client = db();
  const render = await client.render.findUnique({ where: { id: ctx.run.renderId }, include: { editorProject: { select: { id: true, name: true, workspaceId: true, deletedAt: true } } } });
  if (!render?.editorProject || render.editorProject.deletedAt) return { status: "blocked", reason: "missing", text: "This project was deleted." };
  if (render.status === "canceled") return { status: "blocked", reason: "canceled", text: "This export was canceled." };
  const rev = await client.editorRevision.findUnique({ where: { projectId_number: { projectId: render.editorProject.id, number: render.revision } }, select: { timeline: true } });
  const parsed = rev ? parseTimeline(rev.timeline) : null;
  if (!parsed?.ok) return { status: "blocked", reason: "missing", text: "This version of the project isn’t available." };
  const settings = render.settings as unknown as ExportSettings;
  const format = settings.format;
  const resolution = isExportResolution(settings.resolution) ? settings.resolution : "1080p";
  const t: Timeline = { ...parsed.timeline, format };
  const ids = assetIds(t);
  const assets = await client.mediaAsset.findMany({ where: { id: { in: ids }, workspaceId: render.workspaceId, deletedAt: null, status: "ready" }, select: { id: true, storageKey: true, width: true, height: true } });
  if (assets.length !== ids.length) return { status: "blocked", reason: "source", text: "A clip’s source file is missing." };
  for (const id of ids) {
    const lic = await licenseForAsset(client, id, { action: "render" });
    if (lic && !lic.check.ok) return { status: "blocked", reason: "license", text: lic.check.message };
  }
  await client.render.update({ where: { id: render.id }, data: { status: "rendering", statusText: null } });

  const sources: Record<string, SourceInfo> = {};
  for (const a of assets) {
    const url = await signedGetUrl(a.storageKey, { expiresIn: 6 * 3600 });
    const p = await probe(url, ctx.signal);
    sources[a.id] = { url, width: p.width ?? a.width ?? 1920, height: p.height ?? a.height ?? 1080, hasAudio: p.hasAudio };
  }
  const { words } = await transcriptsFor(client, render.workspaceId, ids);
  const kit = await client.brandKit.findFirst({ where: { workspaceId: render.workspaceId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { colours: true, accent: true } });
  const ass = buildEditorAss(t, timelineWords(t, words), { font: CAPTION_FONT, accent: kit?.colours[0] ?? kit?.accent, burnCaptions: settings.burnCaptions !== false });
  const size = exportSize(format, resolution);
  const totalMs = duration(t);

  const stop = new AbortController();
  ctx.signal.addEventListener("abort", () => stop.abort(), { once: true });
  const poll = setInterval(() => {
    void client.render.findUnique({ where: { id: render.id }, select: { status: true } }).then((r) => { if (r?.status === "canceled") stop.abort(); }).catch(() => {});
  }, 3000);
  const key = storageKeys.render(render.workspaceId, render.id);
  const bytes = await withTempDir(async (dir) => {
    await mkdir(join(dir, "fonts"));
    await copyFile(captionFontFile(), join(dir, "fonts", "caption.ttf"));
    await writeFile(join(dir, "edit.ass"), ass, "utf8");
    const g = editorGraph(t, sources, { format, width: size.width, height: size.height, assFile: "edit.ass", fontsDir: "fonts" });
    await writeFile(join(dir, "graph.txt"), g.graph, "utf8");
    let lastPct = -1;
    try {
      await ffmpeg(
        [...g.inputs, "-filter_complex_script", "graph.txt", "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-t", sec(totalMs), "edit.mp4"],
        stop.signal,
        (chunk) => {
          const s = progressSeconds(chunk);
          if (s === null) return;
          const pct = Math.min(99, Math.floor(((s * 1000) / totalMs) * 10) * 10);
          if (pct > lastPct) {
            lastPct = pct;
            void ctx.progress(`${format} · ${resolution} · ${pct}%`).catch(() => {});
          }
        },
        { cwd: dir },
      );
    } catch (e) {
      if (stop.signal.aborted && !ctx.signal.aborted) return null;
      const msg = e instanceof Error ? e.message : "export failed";
      if (/stopped/.test(msg)) throw e;
      throw new RetryableStepError(msg);
    }
    if (stop.signal.aborted) return null;
    const out = join(dir, "edit.mp4");
    await putObject(key, await readFile(out), "video/mp4");
    return (await stat(out)).size;
  }).finally(() => clearInterval(poll));
  if (bytes === null) return { status: "blocked", reason: "canceled", text: "This export was canceled." };
  await client.render.update({ where: { id: render.id }, data: { storageKey: key, sizeBytes: BigInt(bytes) } });
  return { status: "done", actualCredits: Math.min(render.estimatedCredits, editorExportEstimate(totalMs)), detail: `${format} · ${resolution}` };
};

export const EDITOR_RENDER_HANDLERS: Record<string, StepHandler> = { render_edit: renderEdit };
