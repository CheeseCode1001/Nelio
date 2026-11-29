"use client";

import { TRACK_KINDS, TRACK_LABEL, clipDuration, editorClock, mainPositions, type EditorClip, type Timeline, type TrackKind } from "@nelio/domain";
import { Button, Icon, cn, type IconName } from "@nelio/ui";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";

const TRACK_ICON: Record<TrackKind, IconName> = { video: "film", overlay: "layers", text: "type", voice: "mic", music: "music" };
const TRACK_FILL: Record<TrackKind, string> = { video: "bg-violet", overlay: "bg-orange", text: "bg-yellow", voice: "bg-cyan", music: "bg-lime" };
/** The drag payload for a video from the Media panel. */
export const ASSET_DRAG_TYPE = "application/x-nelio-asset";

export interface ClipSpan { clip: EditorClip; kind: TrackKind; start: number; end: number }

/** Every clip with its place on the timeline. */
export function spans(t: Timeline): ClipSpan[] {
  const out: ClipSpan[] = mainPositions(t).map((p) => ({ clip: p.clip, kind: "video" as const, start: p.startMs, end: p.endMs }));
  for (const tr of t.tracks) if (tr.kind !== "video") for (const c of tr.clips) out.push({ clip: c, kind: tr.kind, start: c.atMs, end: c.atMs + clipDuration(c) });
  return out;
}

/** Ruler steps: about `max` labels whatever the length ("0:00 0:05 … 0:40" for 42 s on desktop). */
function ticks(total: number, max: number): number[] {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].map((s) => s * 1000);
  const step = steps.find((s) => total / s <= max) ?? steps.at(-1)!;
  const out: number[] = [];
  for (let at = 0; at < Math.max(total, 1); at += step) out.push(at);
  return out;
}

function Ruler({ total, max, className }: { total: number; max: number; className?: string }) {
  const scale = Math.max(total, 1000);
  return (
    <div aria-hidden="true" className={cn("relative h-[18px] pl-[102px]", className)}>
      <div className="relative h-full">
        {ticks(total, max).map((at) => (
          <span key={at} className="absolute top-0 h-full border-l border-border pl-1 text-[11px] text-muted" style={{ left: `${(at / scale) * 100}%` }}>{editorClock(at)}</span>
        ))}
      </div>
    </div>
  );
}

export function TimelineView({
  t, playhead, playing, selected, readOnly, canUndo, onSelect, onSeek, onToggle, onSplit, onUndo, onDelete, onTrim, onMove, onDropAsset, onAddMedia,
}: {
  t: Timeline;
  playhead: number;
  playing: boolean;
  selected: string | null;
  readOnly?: boolean;
  canUndo?: boolean;
  onSelect: (id: string | null) => void;
  onSeek: (ms: number) => void;
  onToggle: () => void;
  onSplit: () => void;
  onUndo: () => void;
  onDelete: () => void;
  /** A clip edge was dragged: new length in timeline ms, from the left or right edge. */
  onTrim: (id: string, edge: "start" | "end", deltaMs: number) => void;
  /** A clip on an overlay, text or audio track was dragged sideways. */
  onMove: (id: string, deltaMs: number) => void;
  onDropAsset: (assetId: string) => void;
  onAddMedia: () => void;
}) {
  const all = spans(t);
  const total = all.reduce((n, s) => Math.max(n, s.end), 0);
  const scale = Math.max(total, 1000);
  const lane = useRef<HTMLDivElement>(null);
  const sel = all.find((s) => s.clip.id === selected) ?? null;
  const canSplit = !readOnly && Boolean(sel && playhead > sel.start + 200 && playhead < sel.end - 200);

  const msPerPx = () => scale / Math.max(1, lane.current?.getBoundingClientRect().width ?? 1);
  const drag = (e: ReactPointerEvent, apply: (dx: number) => void) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const ratio = msPerPx();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    let last = 0;
    const move = (ev: PointerEvent) => { last = (ev.clientX - x0) * ratio; };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (Math.abs(last) >= 50) apply(Math.round(last));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const seekFrom = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(Math.round(((e.clientX - r.left) / r.width) * scale));
    onSelect(null);
  };
  const onDrop = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(ASSET_DRAG_TYPE);
    if (!id || readOnly) return;
    e.preventDefault();
    onDropAsset(id);
  };
  const allowDrop = (e: React.DragEvent) => { if (!readOnly && e.dataTransfer.types.includes(ASSET_DRAG_TYPE)) e.preventDefault(); };

  const round = "inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border-2 border-border bg-surface-1 text-text disabled:cursor-not-allowed disabled:opacity-45";

  return (
    <section aria-label="Timeline" className="flex min-w-0 flex-col gap-2.5 rounded-[24px] border border-border bg-surface-1 p-[18px]" onDragOver={allowDrop} onDrop={onDrop}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Split at playhead" className={round} onClick={onSplit} disabled={!canSplit}><Icon name="split" size={18} /></button>
        <button type="button" aria-label="Undo" className={round} onClick={onUndo} disabled={readOnly || !canUndo}><Icon name="undo" size={18} /></button>
        <button type="button" aria-label="Delete clip" className={round} onClick={onDelete} disabled={readOnly || !sel}><Icon name="trash" size={18} /></button>
        <span className="grow" />
        <span className="text-[12.5px] font-medium text-muted" aria-live="off">{editorClock(Math.min(playhead, total))} / {editorClock(total)}</span>
        <button type="button" aria-label={playing ? "Pause" : "Play"} className={round} onClick={onToggle} disabled={!total}><Icon name={playing ? "pause" : "play"} size={18} /></button>
      </div>

      {total === 0 ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed border-border p-6 text-center">
          <span className="text-sm font-semibold text-muted">Drag clips here, or add media</span>
          <Button variant="primary" size="sm" icon="plus" onClick={onAddMedia} disabled={readOnly}>Add media</Button>
        </div>
      ) : (
        <>
          <Ruler total={total} max={9} className="hidden md:block" />
          <Ruler total={total} max={5} className="md:hidden" />
          <div className="relative flex flex-col gap-2">
            {TRACK_KINDS.map((kind) => (
              <div key={kind} className="flex items-center gap-2.5">
                <span className="inline-flex w-[92px] flex-none items-center gap-1.5 text-xs font-bold text-muted">
                  <Icon name={TRACK_ICON[kind]} size={14} />
                  {TRACK_LABEL[kind]}
                  {t.tracks.find((x) => x.kind === kind)?.muted ? <span className="sr-only"> (muted)</span> : null}
                </span>
                <div ref={kind === "video" ? lane : undefined} className="relative h-9 min-w-0 grow cursor-pointer rounded-xl bg-surface-2" onClick={seekFrom}>
                  {all.filter((s) => s.kind === kind).map((s, i) => {
                    const on = s.clip.id === selected;
                    const label = `${TRACK_LABEL[kind]} ${s.clip.kind === "text" ? `“${s.clip.text}”` : `clip ${i + 1}`}, ${editorClock(s.start)} to ${editorClock(s.end)}`;
                    return (
                      <button
                        key={s.clip.id}
                        type="button"
                        aria-label={label}
                        aria-pressed={on}
                        onClick={(e) => { e.stopPropagation(); onSelect(on ? null : s.clip.id); }}
                        onPointerDown={kind !== "video" && on ? (e) => drag(e, (dx) => onMove(s.clip.id, dx)) : undefined}
                        className={cn(
                          "absolute inset-y-[5px] box-border min-w-[6px] cursor-pointer overflow-hidden rounded-[9px] border-2 p-0 text-left",
                          TRACK_FILL[kind],
                          on ? "z-[1] border-text shadow-[0_0_0_2px_var(--color-accent)]" : "border-outline",
                          t.tracks.find((x) => x.kind === kind)?.muted && "opacity-50",
                        )}
                        style={{ left: `${(s.start / scale) * 100}%`, width: `calc(${((s.end - s.start) / scale) * 100}% - 3px)` }}
                      >
                        {s.clip.kind === "text" ? <span className="block truncate px-2 text-[11px] font-bold leading-[22px] text-outline">{s.clip.text}</span> : null}
                        {on && !readOnly ? (
                          <>
                            <span aria-hidden="true" onPointerDown={(e) => drag(e, (dx) => onTrim(s.clip.id, "start", dx))} className="absolute inset-y-0 left-0 w-2.5 cursor-ew-resize bg-text/70" />
                            <span aria-hidden="true" onPointerDown={(e) => drag(e, (dx) => onTrim(s.clip.id, "end", dx))} className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize bg-text/70" />
                          </>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-1.5 -top-1.5 z-[2] w-[3px] rounded-sm bg-accent" style={{ left: `calc(102px + (100% - 102px) * ${Math.min(1, playhead / scale)})` }} />
          </div>
        </>
      )}
    </section>
  );
}
