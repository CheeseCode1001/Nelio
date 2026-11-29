"use client";

import type { AiEditView } from "@nelio/db";
import {
  CLIP_FORMATS, EDITOR_CAPTION_STYLES, LIMITS_EDITOR, addClip, captionLines, cleanupSummary, clipDuration, describeTimelineChanges, duration, editorClock,
  editorExportEstimate, mediaClip, rippleDelete, split, timelineWords, trim, updateClip, video, type ExportSettings, type MediaClip, type Timeline, type Word,
} from "@nelio/domain";
import { Banner, Button, ButtonLink, Chip, GlassChip, Icon, PlayDisc, ResponsiveDialog, ShortFrame, cn } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  acceptAiEditAction, aiEditStatusAction, editorAssetAction, exportCheckAction, exportStatusAction, revisionTimelineAction, saveEditorAction, startAiEditAction,
  startExportAction, undoAiEditAction, type EditorExportView,
} from "@/lib/actions/editor";
import type { EditorAsset, EditorWorkspaceData } from "@/lib/editor-workspace";
import { ExportDialog, ExportFailedDialog, ExportNotice } from "./export-dialog";
import { AdjustPanel, AiPanel, AudioPanel, CaptionsPanel, EffectsPanel, MediaPanel, TOOLS, TextPanel, TransitionsPanel, type Tool } from "./panels";
import { spans, TimelineView } from "./timeline-view";
import { useTimelinePlayer } from "./use-player";

export interface EditorWorkspaceHrefs { list: string; upload?: string; translate?: string; schedule?: string }
/** Dev previews: start in a board state without a server. */
export interface WorkspacePreview { tool?: Tool; unsaved?: boolean; offline?: boolean; exportDialog?: boolean; exportRender?: EditorExportView; exportBalance?: number }

const same = (a: Timeline, b: Timeline) => JSON.stringify(a) === JSON.stringify(b);
const DRAFT = (id: string) => `nelio.editor.draft.${id}`;

function savedAgo(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return "Last saved just now";
  if (s < 3600) return `Last saved ${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86_400) return `Last saved ${Math.round(s / 3600)} h ago`;
  return `Last saved ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(iso))}`;
}

const TEXT_POS: Record<string, string> = {
  title: "inset-x-4 top-[14%] text-center font-display text-[22px] font-extrabold leading-tight",
  lower_third: "left-4 right-10 bottom-[32%] rounded-lg bg-[rgba(11,11,20,0.58)] px-2.5 py-1.5 text-[14px] font-bold",
  sticker: "left-1/2 top-[26%] -translate-x-1/2 -rotate-6 rounded-lg border-2 border-outline bg-pink px-2.5 py-1 font-display text-[15px] font-extrabold text-outline",
  body: "inset-x-5 top-[58%] text-center text-[15px] font-semibold",
};

export function EditorWorkspace({ slug, d, hrefs, preview }: { slug?: string; d: EditorWorkspaceData; hrefs: EditorWorkspaceHrefs; preview?: WorkspacePreview }) {
  const router = useRouter();
  const [saved, setSaved] = useState({ version: d.project.version, savedAt: d.project.savedAt, timeline: d.project.timeline });
  const [t, setT] = useState<Timeline>(() => {
    if (!preview?.unsaved) return d.project.timeline;
    const base = d.project.timeline;
    const first = video(base).clips[0];
    const trimmed = first?.kind === "media" ? trim(base, first.id, first.inMs, first.outMs - 2000) : base;
    return { ...trimmed, captions: { ...trimmed.captions, sizePct: 120 } };
  });
  const [past, setPast] = useState<Timeline[]>([]);
  const [assets, setAssets] = useState<Record<string, EditorAsset>>(d.assets);
  const [tool, setTool] = useState<Tool>(preview?.tool ?? "ai");
  const [selected, setSelected] = useState<string | null>(null);
  const [edit, setEdit] = useState<AiEditView | null>(d.aiEdit);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState<"start" | "accept" | "undo" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; conflict?: boolean } | null>(null);
  const [online, setOnline] = useState(!preview?.offline);
  const [adding, setAdding] = useState<string | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(Boolean(preview?.exportDialog));
  const [exportSettings, setExportSettings] = useState<ExportSettings>({ format: d.project.timeline.format, resolution: "1080p", burnCaptions: true });
  const [exportCheck, setExportCheck] = useState<{ estimate: number | null; block: string | null }>({ estimate: preview ? editorExportEstimate(duration(d.project.timeline)) : null, block: null });
  const [exportBusy, setExportBusy] = useState(false);
  const [render, setRender] = useState<EditorExportView | null>(preview?.exportRender ?? d.exportRender);
  const [failedOpen, setFailedOpen] = useState(preview?.exportRender?.status === "failed");
  const [now, setNow] = useState(() => Date.parse(d.project.savedAt) + 120_000);
  const editedOffline = useRef(false);

  const previewing = edit?.status === "preview" && edit.proposed ? edit.proposed : null;
  const shown = previewing ?? t;
  const readOnly = !d.canEdit;
  const locked = readOnly || Boolean(previewing);
  const changes = describeTimelineChanges(saved.timeline, t);
  const dirty = !same(saved.timeline, t);

  // ------------------------------------------------------------- clock for "Last saved …"
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);

  // ------------------------------------------------------------- local draft and offline
  useEffect(() => {
    if (!slug) return;
    // Edits kept on this device (offline, or a closed tab) come back as unsaved edits on the same version.
    const id = setTimeout(() => {
      try {
        const raw = localStorage.getItem(DRAFT(d.project.id));
        const draft = raw ? (JSON.parse(raw) as { base: number; timeline: Timeline }) : null;
        if (draft?.base === d.project.version && !same(draft.timeline, d.project.timeline)) setT(draft.timeline);
        else if (draft) localStorage.removeItem(DRAFT(d.project.id));
      } catch { /* storage unavailable: edits live in memory only */ }
    }, 0);
    return () => clearTimeout(id);
  }, [slug, d.project.id, d.project.version, d.project.timeline]);
  useEffect(() => {
    if (!slug) return;
    try {
      if (dirty) localStorage.setItem(DRAFT(d.project.id), JSON.stringify({ base: saved.version, timeline: t }));
      else localStorage.removeItem(DRAFT(d.project.id));
    } catch { /* ignore */ }
  }, [slug, dirty, t, saved.version, d.project.id]);
  useEffect(() => {
    if (preview?.offline) return;
    const sync = () => setOnline(navigator.onLine);
    const first = setTimeout(sync, 0);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => { clearTimeout(first); window.removeEventListener("online", sync); window.removeEventListener("offline", sync); };
  }, [preview?.offline]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ------------------------------------------------------------- playback, words, captions
  const urls = useMemo(() => Object.fromEntries(Object.values(assets).map((a) => [a.id, a.videoUrl])), [assets]);
  const { video: videoRef, ms: playMs, playing, seek, toggle, onTime, onLoaded } = useTimelinePlayer(shown, urls);
  const wordsByAsset = useMemo(() => Object.fromEntries(Object.values(assets).map((a) => [a.id, a.words.map(([s, e, w]) => ({ s, e, w, sp: 0 }) as Word)])), [assets]);
  const words = useMemo(() => timelineWords(shown, wordsByAsset), [shown, wordsByAsset]);
  const lines = useMemo(() => captionLines(shown, words), [shown, words]);
  const language = "en";
  const info = useMemo(() => {
    if (!words.length) return { silences: "Needs speech on the timeline", fillers: "Needs speech on the timeline" };
    const c = cleanupSummary(words, language);
    return {
      silences: c.pauses ? `${c.pauses} pause${c.pauses === 1 ? "" : "s"}, saves ${editorClock(c.pauseMs)}` : "No long pauses found",
      fillers: c.fillers ? `${c.fillerWords.map((w) => `“${w}”`).join(", ")}: ${c.fillers} found` : "No filler words found",
    };
  }, [words]);

  // ------------------------------------------------------------- editing
  const change = useCallback((next: Timeline) => {
    if (locked) return;
    setPast((p) => [...p.slice(-49), t]);
    setT(next);
    if (!online) editedOffline.current = true;
  }, [locked, t, online]);
  const sel = spans(shown).find((s) => s.clip.id === selected) ?? null;
  const undo = () => {
    const prev = past.at(-1);
    if (!prev || locked) return;
    setPast((p) => p.slice(0, -1));
    setT(prev);
  };
  const onSplit = () => { if (sel) change(split(t, sel.clip.id, playMs)); };
  const onDelete = () => { if (sel) { change(rippleDelete(t, sel.clip.id)); setSelected(null); } };
  const onTrim = (id: string, edge: "start" | "end", dx: number) => {
    const s = spans(t).find((x) => x.clip.id === id);
    if (!s) return;
    if (s.clip.kind === "text") {
      const c = s.clip;
      const patch = edge === "start" ? { atMs: Math.max(0, c.atMs + dx), durMs: Math.max(LIMITS_EDITOR.minClipMs, c.durMs - dx) } : { durMs: Math.max(LIMITS_EDITOR.minClipMs, c.durMs + dx) };
      return change(updateClip(t, id, patch));
    }
    const c = s.clip as MediaClip;
    const max = assets[c.assetId]?.durationMs || c.outMs;
    const delta = Math.round(dx * c.speed);
    const inMs = edge === "start" ? Math.min(Math.max(0, c.inMs + delta), c.outMs - LIMITS_EDITOR.minClipMs) : c.inMs;
    const outMs = edge === "end" ? Math.max(Math.min(max, c.outMs + delta), c.inMs + LIMITS_EDITOR.minClipMs) : c.outMs;
    let next = trim(t, id, inMs, outMs);
    if (edge === "start" && s.kind !== "video") next = updateClip(next, id, { atMs: Math.max(0, c.atMs + dx) });
    change(next);
  };
  const onMove = (id: string, dx: number) => {
    const s = spans(t).find((x) => x.clip.id === id);
    if (s && s.kind !== "video") change(updateClip(t, id, { atMs: Math.max(0, s.start + dx) }));
  };
  const addAsset = async (assetId: string, to: "video" | "overlay") => {
    if (locked) return;
    setError(null);
    let a = assets[assetId];
    if (!a && slug) {
      setAdding(assetId);
      const r = await editorAssetAction(slug, assetId);
      setAdding(null);
      if (!r.ok) return setError({ text: r.error });
      a = r.asset;
      setAssets((m) => ({ ...m, [assetId]: r.asset }));
    }
    const lib = d.library.find((x) => x.id === assetId);
    const len = a?.durationMs || lib?.durationMs || 0;
    if (len < LIMITS_EDITOR.minClipMs) return setError({ text: "This video has no length to edit." });
    const c = to === "video"
      ? mediaClip(assetId, 0, len)
      : mediaClip(assetId, 0, Math.min(len, 5000), { atMs: Math.round(playMs), volume: 0, box: { x: 0.6, y: 0.06, w: 0.34, h: 0.24 } });
    change(addClip(t, to, c));
    setSelected(c.id);
  };

  // ------------------------------------------------------------- saving
  const save = useCallback(async (note?: string): Promise<number | null> => {
    if (!slug) {
      setSaved({ version: saved.version + 1, savedAt: new Date().toISOString(), timeline: t });
      return saved.version + 1;
    }
    setSaving(true);
    setError(null);
    const r = await saveEditorAction(slug, d.project.id, saved.version, t, note);
    setSaving(false);
    if (!r.ok) { setError({ text: r.error, conflict: r.conflict }); return null; }
    setSaved({ version: r.version, savedAt: r.savedAt, timeline: t });
    editedOffline.current = false;
    return r.version;
  }, [slug, d.project.id, saved.version, t]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && online && !readOnly) void save();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [dirty, online, readOnly, save]);
  // Back online: edits made while offline sync by themselves.
  useEffect(() => {
    if (online && dirty && editedOffline.current && slug && !readOnly) void save("Synced after being offline");
  }, [online, dirty, slug, readOnly, save]);

  // ------------------------------------------------------------- Nelio AI
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!slug || !edit || (edit.status !== "queued" && edit.status !== "running")) return;
    poll.current = setTimeout(async () => {
      const r = await aiEditStatusAction(slug, edit.id);
      if (r.ok) setEdit(r.edit);
      else setEdit(null);
    }, 1500);
    return () => { if (poll.current) clearTimeout(poll.current); };
  }, [slug, edit]);
  const runAi = async (action: "silences" | "fillers" | "enhance_voice" | "ask") => {
    if (readOnly) return;
    setError(null);
    if (!slug) {
      setEdit({ id: "preview", action, prompt: action === "ask" ? ask : null, status: action === "ask" ? "running" : "preview", baseVersion: saved.version, summary: action === "ask" ? null : "Previews don’t change anything.", change: null, steps: [], proposed: action === "ask" ? null : t, estimatedCredits: 0, actualCredits: 0 });
      return;
    }
    setBusy("start");
    let version = saved.version;
    if (dirty) {
      const v = await save("Saved before a Nelio AI edit");
      if (v === null) return setBusy(null);
      version = v;
    }
    const r = await startAiEditAction(slug, d.project.id, action, action === "ask" ? ask : null, version);
    setBusy(null);
    if (!r.ok) return setError({ text: r.error, conflict: r.conflict });
    setEdit(r.edit);
    if (action === "ask") setAsk("");
  };
  const accept = async () => {
    if (!edit) return;
    if (!slug) { if (edit.proposed) { setSaved({ version: saved.version + 1, savedAt: new Date().toISOString(), timeline: edit.proposed }); setT(edit.proposed); } setEdit(null); return; }
    setBusy("accept");
    const r = await acceptAiEditAction(slug, d.project.id, edit.id);
    setBusy(null);
    if (!r.ok) { setEdit(null); return setError({ text: r.error, conflict: r.conflict }); }
    setPast((p) => [...p.slice(-49), t]);
    setSaved({ version: r.version, savedAt: r.savedAt, timeline: r.timeline });
    setT(r.timeline);
    setEdit(null);
  };
  const undoPreview = async () => {
    if (!edit) return;
    if (slug) {
      setBusy("undo");
      await undoAiEditAction(slug, edit.id);
      setBusy(null);
    }
    setEdit(null);
  };

  // ------------------------------------------------------------- versions and export
  const restore = async (number: number) => {
    if (!slug) return setVersionsOpen(false);
    const r = await revisionTimelineAction(slug, d.project.id, number);
    if (!r.ok) return setError({ text: r.error });
    for (const id of new Set(video(r.timeline).clips.flatMap((c) => (c.kind === "media" && !assets[c.assetId] ? [c.assetId] : [])))) {
      const a = await editorAssetAction(slug, id);
      if (a.ok) setAssets((m) => ({ ...m, [id]: a.asset }));
    }
    change(r.timeline);
    setVersionsOpen(false);
  };
  // ------------------------------------------------------------- export (ED-03)
  const openExport = async () => {
    setFailedOpen(false);
    setExportSettings((s) => ({ ...s, format: t.format }));
    setExportOpen(true);
    if (!slug) return;
    setExportCheck({ estimate: null, block: null });
    const r = await exportCheckAction(slug, d.project.id);
    setExportCheck(r.ok ? { estimate: dirty ? editorExportEstimate(duration(t)) : r.estimate, block: r.block } : { estimate: null, block: r.error });
  };
  const runExport = async () => {
    if (!slug) {
      setExportOpen(false);
      setRender({ id: "preview", status: "rendering", resolution: exportSettings.resolution, format: exportSettings.format, estimatedCredits: exportCheck.estimate ?? 0, actualCredits: 0, progress: 40, reason: null, createdAt: new Date().toISOString(), finishedAt: null, downloadUrl: null });
      return;
    }
    setExportBusy(true);
    setError(null);
    let version = saved.version;
    if (dirty && !readOnly) {
      const v = await save("Saved for export");
      if (v === null) return setExportBusy(false);
      version = v;
    }
    const r = await startExportAction(slug, d.project.id, version, exportSettings);
    setExportBusy(false);
    if (!r.ok) return setExportCheck((c) => ({ ...c, block: r.error }));
    setExportOpen(false);
    setRender(r.render);
  };
  useEffect(() => {
    if (!slug || !render || (render.status !== "queued" && render.status !== "rendering")) return;
    const id = setTimeout(async () => {
      const r = await exportStatusAction(slug, render.id);
      if (!r.ok) return setRender(null);
      setRender(r.render);
      if (r.render.status === "failed") setFailedOpen(true);
    }, 3000);
    return () => clearTimeout(id);
  }, [slug, render]);

  // ------------------------------------------------------------- the preview frame
  const total = duration(shown);
  const at = playMs;
  const cap = shown.captions;
  const line = cap.enabled ? lines.find((l) => at >= l.start && at < l.end)?.text ?? "" : "";
  const overlayText = shown.hook && (at < 3000 || !playing) ? shown.hook.toUpperCase() : line;
  const fmt = CLIP_FORMATS[shown.format];
  const current = spans(shown).filter((s) => at >= s.start && at < s.end);
  const curVideo = current.find((s) => s.kind === "video")?.clip as MediaClip | undefined;
  const adj = curVideo?.adjust;
  const anyUrl = Object.values(urls).some(Boolean);
  const crumb = d.project.name.replace(/ · edit$/, "");
  const empty = total === 0;

  const frame = empty ? (
    <div className="mx-auto flex w-full max-w-[300px] flex-col items-center justify-center gap-3 rounded-[26px] border-2 border-dashed border-border px-5 py-10 text-center" style={{ aspectRatio: `${fmt.width}/${fmt.height}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- design illustration, fixed size */}
      <img src="/studio/editor-empty.webp" alt="" aria-hidden="true" width={110} height={110} className="block size-[110px] flex-none object-contain" />
      <h3 className="m-0 font-display text-[17px] font-bold text-text">Nothing on the timeline yet</h3>
      <p className="m-0 text-[13px] text-muted">Add a clip from your videos.</p>
      <Button variant="primary" size="sm" icon="plus" onClick={() => setTool("media")} disabled={readOnly}>Add media</Button>
    </div>
  ) : (
    <ShortFrame
      label="Preview"
      aspect={`${fmt.width}/${fmt.height}`}
      className={cn("mx-auto", shown.format === "9:16" ? "max-w-[300px]" : "")}
      media={
        <>
          {anyUrl ? (
            <video
              ref={videoRef}
              playsInline
              preload="metadata"
              poster={curVideo ? assets[curVideo.assetId]?.posterUrl ?? undefined : undefined}
              onTimeUpdate={onTime}
              onLoadedMetadata={onLoaded}
              className="absolute inset-0 size-full object-cover"
              style={adj ? { filter: `brightness(${1 + adj.brightness}) contrast(${adj.contrast}) saturate(${adj.saturation})` } : undefined}
            />
          ) : curVideo && assets[curVideo.assetId]?.posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
            <img src={assets[curVideo.assetId]!.posterUrl!} alt="" className="absolute inset-0 size-full object-cover" />
          ) : null}
          {current.filter((s) => s.kind === "overlay" && s.clip.kind === "media").map((s) => {
            const c = s.clip as MediaClip;
            const b = c.box ?? { x: 0.6, y: 0.06, w: 0.34, h: 0.24 };
            const poster = assets[c.assetId]?.posterUrl;
            return (
              <span key={c.id} aria-hidden="true" className="absolute overflow-hidden rounded-xl border-2 border-outline bg-orange" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                {poster ? <img src={poster} alt="" className="size-full object-cover" /> : null}
              </span>
            );
          })}
          {current.filter((s) => s.clip.kind === "text").map((s) => {
            const c = s.clip as { id: string; text: string; style: string; color?: string };
            return <span key={c.id} className={cn("absolute z-[1] text-white", TEXT_POS[c.style])} style={c.style !== "sticker" && c.color ? { color: c.color } : undefined}>{c.text}</span>;
          })}
        </>
      }
      hook={overlayText || null}
      hookStyle={{ fontSize: Math.round(15 * (cap.sizePct / 100)) }}
      chips={
        <>
          {previewing ? <GlassChip icon="eye">Preview</GlassChip> : null}
          <GlassChip>{shown.format}</GlassChip>
        </>
      }
      center={<PlayDisc playing={playing} onClick={toggle} />}
      title={shown.hook || crumb}
      meta={`${editorClock(at)} of ${editorClock(total)}`}
      right={<GlassChip icon="wand">{EDITOR_CAPTION_STYLES[cap.style].label}</GlassChip>}
    />
  );

  const panel = (() => {
    const common = { t, selected: sel, readOnly: locked, change };
    switch (tool) {
      case "media": return <MediaPanel library={d.library} adding={adding} readOnly={locked} onAdd={(id, to) => void addAsset(id, to)} uploadHref={hrefs.upload} />;
      case "text": return <TextPanel {...common} playhead={playMs} colours={d.colours} select={setSelected} />;
      case "captions": return <CaptionsPanel t={t} lines={lines} language={language} readOnly={locked} change={change} translate={hrefs.translate ? <ButtonLink href={hrefs.translate} variant="secondary" size="sm" icon="globe">Translate</ButtonLink> : <Chip icon="globe">Translate · soon</Chip>} />;
      case "audio": return <AudioPanel {...common} />;
      case "effects": return <EffectsPanel {...common} />;
      case "transitions": return <TransitionsPanel {...common} />;
      case "adjust": return <AdjustPanel {...common} />;
      default: return (
        <AiPanel
          edit={edit} info={info} enhanceOn={t.enhanceVoice} ask={ask} setAsk={setAsk} estimate={d.askEstimate} configured={d.aiConfigured || !slug}
          busy={busy} readOnly={readOnly || !online} onRun={(a) => void runAi(a)} onAccept={() => void accept()} onUndo={() => void undoPreview()} onDismiss={() => setEdit(null)}
        />
      );
    }
  })();

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 text-[13px] font-semibold text-muted">
            <a href={hrefs.list} className="tap-target text-muted no-underline hover:text-text">Editor</a> › {crumb}
          </nav>
          <h1 className="m-0 break-words font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">{d.project.name}</h1>
          <p className="m-0 mt-1.5 text-[15px] leading-[1.55] text-muted">
            {saving ? "Saving…" : savedAgo(saved.savedAt, now)} · {shown.format} · {editorClock(total)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" icon="clock" onClick={() => setVersionsOpen(true)}>Versions</Button>
          <Button variant="secondary" icon="msg" onClick={() => setCommentsOpen(true)}>Comments</Button>
          <Button variant="primary" icon="download" onClick={() => void openExport()} disabled={empty || !online}>Export</Button>
        </div>
      </header>

      {readOnly ? <Banner tone="blue" title="View only" text="You can play this edit. Changing it needs editor access in this workspace." /> : null}
      {!online ? (
        <Banner tone="warn" title="You’re offline" text="Edits are kept on this device and sync when you’re back." />
      ) : dirty && !readOnly ? (
        <Banner tone="blue" title="You have unsaved edits" text={changes || "Your edits haven’t been saved yet."} action={<Button variant="secondary" size="sm" onClick={() => void save()} loading={saving}>Save</Button>} />
      ) : null}
      {error ? (
        <Banner tone="err" title={error.conflict ? "Saved somewhere else" : "That didn’t work"} text={error.text} action={error.conflict ? <Button variant="secondary" size="sm" onClick={() => router.refresh()}>Refresh</Button> : undefined} />
      ) : null}

      <div className="flex flex-wrap items-start gap-4">
        <nav aria-label="Editor tools" className="flex w-full gap-1 overflow-x-auto rounded-[22px] border border-border bg-surface-1 p-2 md:w-auto md:flex-col md:self-start">
          {TOOLS.map((x) => (
            <button
              key={x.key}
              type="button"
              aria-pressed={tool === x.key}
              onClick={() => setTool(x.key)}
              className={cn("flex min-w-16 flex-none cursor-pointer flex-col items-center gap-1 rounded-[14px] border-0 px-1 py-2.5 text-[11.5px] font-bold", tool === x.key ? "bg-accent text-on-accent" : "bg-transparent text-muted")}
            >
              <Icon name={x.icon} size={18} />
              {x.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-[1_1_300px]">{frame}</div>
        <div className="min-w-0 flex-[1_1_320px]">{panel}</div>
      </div>

      <TimelineView
        t={shown}
        playhead={playMs}
        playing={playing}
        selected={selected}
        readOnly={locked}
        canUndo={past.length > 0}
        onSelect={setSelected}
        onSeek={seek}
        onToggle={toggle}
        onSplit={onSplit}
        onUndo={undo}
        onDelete={onDelete}
        onTrim={onTrim}
        onMove={onMove}
        onDropAsset={(id) => void addAsset(id, "video")}
        onAddMedia={() => setTool("media")}
      />
      <span className="sr-only" role="status">{previewing ? "Showing the Nelio AI preview. Accept or undo it to keep editing." : ""}</span>

      <ResponsiveDialog open={versionsOpen} onOpenChange={setVersionsOpen} title="Versions" maxWidth={480}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {d.revisions.map((r) => (
            <li key={r.number} className="flex items-center gap-3 rounded-row border border-border px-4 py-3">
              <div className="min-w-0 grow">
                <div className="text-sm font-bold text-text">Version {r.number}{saved.version === r.number ? " · current" : ""}</div>
                <div className="text-[13px] text-muted">{r.when} · {r.by}{r.note ? ` · ${r.note}` : ""}</div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void restore(r.number)} disabled={locked || saved.version === r.number}>Restore</Button>
            </li>
          ))}
        </ul>
        <p className="m-0 text-[13px] text-muted">Restoring puts that version on the timeline as unsaved edits; save to keep it as a new version.</p>
        <Button variant="ghost" onClick={() => setVersionsOpen(false)}>Close</Button>
      </ResponsiveDialog>

      <ExportDialog
        open={exportOpen} onOpenChange={setExportOpen} name={crumb} length={editorClock(duration(t))} settings={exportSettings} setSettings={setExportSettings}
        estimate={exportCheck.estimate} balance={preview?.exportBalance ?? null} block={exportCheck.block} unsaved={dirty && !readOnly} busy={exportBusy} onExport={() => void runExport()}
      />
      <ExportFailedDialog open={failedOpen} onOpenChange={(v) => { setFailedOpen(v); if (!v) setRender(null); }} r={render} onRetry={() => void openExport()} />
      {render && (render.status === "queued" || render.status === "rendering" || render.status === "ready") ? <ExportNotice r={render} name={crumb} onClose={() => setRender(null)} scheduleHref={hrefs.schedule} /> : null}

      <ResponsiveDialog open={commentsOpen} onOpenChange={setCommentsOpen} title="Comments" maxWidth={440}>
        <p className="m-0 text-sm text-muted">Comments on an edit arrive with reviews and approvals. Until then, export a draft and share it for feedback.</p>
        <Button variant="ghost" onClick={() => setCommentsOpen(false)}>Close</Button>
      </ResponsiveDialog>
    </div>
  );
}
