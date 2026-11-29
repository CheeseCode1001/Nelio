"use client";

import type { AiEditView } from "@nelio/db";
import {
  EDITOR_CAPTION_STYLES, LIMITS_EDITOR, TEXT_STYLES, addClip, editorClock, newId, updateClip,
  type CaptionLine, type EditorCaptionStyle, type MediaClip, type TextClip, type TextStyle, type Timeline, type TrackKind,
} from "@nelio/domain";
import { Button, ButtonLink, Chip, Icon, Switch, cn, type IconName } from "@nelio/ui";
import { useState, type ReactNode } from "react";
import { ASSET_DRAG_TYPE, type ClipSpan } from "./timeline-view";

export type Tool = "media" | "text" | "captions" | "audio" | "effects" | "transitions" | "adjust" | "ai";
export const TOOLS: { key: Tool; label: string; icon: IconName }[] = [
  { key: "media", label: "Media", icon: "film" },
  { key: "text", label: "Text", icon: "type" },
  { key: "captions", label: "Captions", icon: "captions" },
  { key: "audio", label: "Audio", icon: "music" },
  { key: "effects", label: "Effects", icon: "sparkle" },
  { key: "transitions", label: "Transitions", icon: "layers" },
  { key: "adjust", label: "Adjust", icon: "sliders" },
  { key: "ai", label: "Nelio AI", icon: "wand" },
];

/** The side panel card (board: 24 px radius, 18 px padding). */
export function Panel({ title, right, children, label }: { title: string; right?: ReactNode; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="flex min-w-0 flex-col gap-3.5 rounded-[24px] border border-border bg-surface-1 p-[18px]">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="m-0 font-display text-[17px] font-bold leading-[1.25] text-text">{title}</h3>
        <span className="grow" />
        {right}
      </div>
      {children}
    </section>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="m-0 text-[13px] leading-[1.5] text-muted">{children}</p>;
const Soon = ({ items }: { items: string }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border p-3 text-[13px] text-muted">
    <Chip icon="clock">Coming soon</Chip>
    <span>{items}</span>
  </div>
);

function Slider({ id, label, value, min, max, step, onChange, disabled, format }: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; disabled?: boolean; format: (v: number) => string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[13px]">
        <label htmlFor={id} className="font-semibold text-text">{label}</label>
        <span className="font-medium text-muted">{format(value)}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="h-11 w-full cursor-pointer accent-[var(--color-accent)] disabled:cursor-not-allowed" />
    </div>
  );
}

function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string; soon?: boolean }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled || o.soon}
          onClick={() => onChange(o.value)}
          className={cn("inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-2 px-4 text-sm font-bold disabled:cursor-not-allowed", value === o.value ? "border-accent bg-accent-tint text-accent-text" : "border-border bg-surface-1 text-text", o.soon && "opacity-55")}
        >
          {o.label}
          {o.soon ? <span className="text-[11px] font-semibold text-muted">soon</span> : null}
        </button>
      ))}
    </div>
  );
}

const pick = (selected: ClipSpan | null, kind?: "media" | "text") => (selected && (!kind || selected.clip.kind === kind) ? selected : null);

// ------------------------------------------------------------------ Media

export function MediaPanel({ library, adding, readOnly, onAdd, uploadHref }: {
  library: { id: string; title: string; durationMs: number; posterUrl: string | null }[];
  adding: string | null;
  readOnly: boolean;
  onAdd: (assetId: string, to: "video" | "overlay") => void;
  uploadHref?: string;
}) {
  return (
    <Panel title="Media" right={uploadHref ? <ButtonLink href={uploadHref} variant="ghost" size="sm" icon="upload">Upload</ButtonLink> : null}>
      {library.length ? (
        <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 min-[420px]:grid-cols-2">
          {library.map((a) => (
            <li
              key={a.id}
              draggable={!readOnly}
              onDragStart={(e) => { e.dataTransfer.setData(ASSET_DRAG_TYPE, a.id); e.dataTransfer.effectAllowed = "copy"; }}
              className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border p-2.5"
            >
              <div className="relative aspect-video overflow-hidden rounded-xl bg-violet">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                {a.posterUrl ? <img src={a.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                <span className="absolute bottom-1.5 right-1.5 rounded-full bg-[rgba(11,11,20,0.58)] px-2 py-0.5 text-[11px] font-bold text-white">{editorClock(a.durationMs)}</span>
              </div>
              <span className="truncate text-[13px] font-bold text-text">{a.title}</span>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="secondary" icon="plus" onClick={() => onAdd(a.id, "video")} loading={adding === a.id} disabled={readOnly}>Add</Button>
                <Button size="sm" variant="ghost" icon="layers" onClick={() => onAdd(a.id, "overlay")} disabled={readOnly || adding === a.id}>Overlay</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Hint>No processed videos yet. Upload one in the Clipping Studio; it appears here when it’s ready.</Hint>
      )}
      <Hint>Drag a video onto the timeline, or use Add. Overlay places it picture in picture at the playhead.</Hint>
    </Panel>
  );
}

// ------------------------------------------------------------------ Text

const TEXT_LABEL: Record<TextStyle, string> = { title: "Title", lower_third: "Lower third", sticker: "Sticker", body: "Body text" };
const TEXT_DEFAULT: Record<TextStyle, string> = { title: "Your title", lower_third: "Name · Role", sticker: "NEW", body: "Add your text" };

export function TextPanel({ t, selected, playhead, colours, readOnly, change, select }: { t: Timeline; selected: ClipSpan | null; playhead: number; colours: string[]; readOnly: boolean; change: (t: Timeline) => void; select: (id: string) => void }) {
  const s = pick(selected, "text");
  const clip = s?.clip as TextClip | undefined;
  const add = (style: TextStyle) => {
    const c: TextClip = { id: newId("t"), kind: "text", text: TEXT_DEFAULT[style], style, atMs: Math.round(playhead), durMs: 3000, color: colours[0] };
    change(addClip(t, "text", c));
    select(c.id);
  };
  return (
    <Panel title="Text">
      <div className="grid grid-cols-2 gap-2">
        {TEXT_STYLES.map((st) => (
          <Button key={st} variant="secondary" size="sm" icon="plus" onClick={() => add(st)} disabled={readOnly}>{TEXT_LABEL[st]}</Button>
        ))}
      </div>
      {clip ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
          <label htmlFor="text-clip" className="text-[13px] font-semibold text-text">Text</label>
          <input id="text-clip" value={clip.text} maxLength={LIMITS_EDITOR.maxTextChars} disabled={readOnly} onChange={(e) => change(updateClip(t, clip.id, { text: e.target.value || " " }))} className="box-border min-h-11 rounded-xl border-2 border-border bg-surface-1 px-3 text-sm text-text" />
          <Slider id="text-dur" label="On screen" value={clip.durMs} min={500} max={15_000} step={100} onChange={(v) => change(updateClip(t, clip.id, { durMs: v }))} disabled={readOnly} format={(v) => `${(v / 1000).toFixed(1)} s`} />
          <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-2">
            {colours.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={clip.color === c} aria-label={`Colour ${c}`} disabled={readOnly} onClick={() => change(updateClip(t, clip.id, { color: c }))} className={cn("size-11 cursor-pointer rounded-full border-2", clip.color === c ? "border-accent" : "border-border")} style={{ background: c }} />
            ))}
          </div>
        </div>
      ) : (
        <Hint>Text is added at the playhead. Select text on the timeline to change it; drag it to move it.</Hint>
      )}
      <Hint>Colours come from your brand kit.</Hint>
    </Panel>
  );
}

// ------------------------------------------------------------------ Captions

const STYLE_LOOK: Record<EditorCaptionStyle, string> = {
  bold_pop: "bg-yellow text-outline",
  clean: "bg-white text-outline",
  neon: "bg-outline text-lime",
  karaoke: "bg-violet text-outline",
};

export function CaptionsPanel({ t, lines, language, readOnly, change, translate }: { t: Timeline; lines: CaptionLine[]; language: string; readOnly: boolean; change: (t: Timeline) => void; translate?: ReactNode }) {
  const [editing, setEditing] = useState<string | null>(null);
  const set = (patch: Partial<Timeline["captions"]>) => change({ ...t, captions: { ...t.captions, ...patch } });
  const langLabel = new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language;
  return (
    <Panel title="Captions" right={translate}>
      <div role="radiogroup" aria-label="Caption style" className="grid grid-cols-2 gap-2">
        {(Object.keys(EDITOR_CAPTION_STYLES) as EditorCaptionStyle[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={t.captions.style === k} disabled={readOnly} onClick={() => set({ style: k })} className={cn("min-h-12 cursor-pointer rounded-2xl border-[3px] px-3 font-display text-sm font-extrabold", STYLE_LOOK[k], t.captions.style === k ? "border-accent" : "border-outline")}>
            {EDITOR_CAPTION_STYLES[k].label}
          </button>
        ))}
      </div>
      <Switch id="cap-on" label="Show captions" checked={t.captions.enabled} onChange={(v) => set({ enabled: v })} disabled={readOnly} />
      <Switch id="cap-kw" label="Highlight keywords" checked={t.captions.highlightKeywords} onChange={(v) => set({ highlightKeywords: v })} disabled={readOnly} />
      <div className="flex items-center gap-2">
        <span className="grow text-[13px] font-semibold text-text">Size</span>
        <button type="button" aria-label="Smaller captions" className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-2 border-border bg-surface-1 text-lg font-bold text-text disabled:opacity-45" disabled={readOnly || t.captions.sizePct <= 80} onClick={() => set({ sizePct: t.captions.sizePct - 10 })}>−</button>
        <span className="w-12 text-center text-sm font-bold text-text">{t.captions.sizePct}%</span>
        <button type="button" aria-label="Bigger captions" className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-2 border-border bg-surface-1 text-lg font-bold text-text disabled:opacity-45" disabled={readOnly || t.captions.sizePct >= 140} onClick={() => set({ sizePct: t.captions.sizePct + 10 })}>+</button>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-text">Language</span>
        <span className="flex min-h-11 items-center rounded-full border-2 border-border px-4 text-sm text-text">{langLabel}</span>
      </div>
      {lines.length ? (
        <ul className="m-0 flex max-h-[300px] list-none flex-col gap-1.5 overflow-y-auto p-0">
          {lines.map((l) => (
            <li key={l.key} className="flex items-start gap-2 rounded-2xl border border-border px-3 py-2.5">
              <div className="flex min-w-0 grow flex-col gap-0.5">
                {editing === l.key ? (
                  <input
                    autoFocus
                    aria-label={`Caption at ${editorClock(l.start)}`}
                    defaultValue={l.text}
                    maxLength={200}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.text) set({ overrides: { ...t.captions.overrides, [l.key]: v } }); setEditing(null); }}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }}
                    className="box-border min-h-11 rounded-xl border-2 border-accent bg-surface-1 px-3 text-sm text-text"
                  />
                ) : (
                  <button type="button" disabled={readOnly} onClick={() => setEditing(l.key)} className="cursor-text border-0 bg-transparent p-0 text-left text-sm font-semibold text-text">{l.text}</button>
                )}
                <span className="text-xs text-muted">{editorClock(l.start)} – {editorClock(l.end)}{l.edited ? " · edited" : ""}</span>
              </div>
              <span className="text-[11px] font-bold uppercase text-muted">{language.slice(0, 2)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Hint>No speech on the timeline yet, so there are no captions. Add a video with speech.</Hint>
      )}
      <Soon items="Emoji suggestions" />
    </Panel>
  );
}

// ------------------------------------------------------------------ Audio

export function AudioPanel({ t, selected, readOnly, change }: { t: Timeline; selected: ClipSpan | null; readOnly: boolean; change: (t: Timeline) => void }) {
  const s = pick(selected, "media");
  const clip = s?.clip as MediaClip | undefined;
  const mute = (kind: TrackKind, v: boolean) => change({ ...t, tracks: t.tracks.map((x) => (x.kind === kind ? { ...x, muted: v } : x)) });
  return (
    <Panel title="Audio">
      <Switch id="aud-enh" label="Enhance voice" sub="Reduces background noise and evens out loudness when you export." checked={t.enhanceVoice} onChange={(v) => change({ ...t, enhanceVoice: v })} disabled={readOnly} />
      {clip ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
          <Slider id="aud-vol" label="Clip volume" value={clip.volume} min={0} max={200} step={5} onChange={(v) => change(updateClip(t, clip.id, { volume: v }))} disabled={readOnly} format={(v) => `${v}%`} />
          <Slider id="aud-in" label="Fade in" value={clip.fadeInMs} min={0} max={3000} step={100} onChange={(v) => change(updateClip(t, clip.id, { fadeInMs: v }))} disabled={readOnly} format={(v) => `${(v / 1000).toFixed(1)} s`} />
          <Slider id="aud-out" label="Fade out" value={clip.fadeOutMs} min={0} max={3000} step={100} onChange={(v) => change(updateClip(t, clip.id, { fadeOutMs: v }))} disabled={readOnly} format={(v) => `${(v / 1000).toFixed(1)} s`} />
        </div>
      ) : (
        <Hint>Select a clip on the timeline to change its volume and fades.</Hint>
      )}
      <div className="flex flex-col gap-2">
        {(["video", "voice", "music"] as const).map((k) => (
          <Switch key={k} id={`mute-${k}`} label={`Mute ${k === "video" ? "video sound" : k}`} checked={Boolean(t.tracks.find((x) => x.kind === k)?.muted)} onChange={(v) => mute(k, v)} disabled={readOnly} />
        ))}
      </div>
      <Soon items="Voiceover recording, the music and sound library" />
    </Panel>
  );
}

// ------------------------------------------------------------------ Effects, Transitions, Adjust

export function EffectsPanel({ t, selected, readOnly, change }: { t: Timeline; selected: ClipSpan | null; readOnly: boolean; change: (t: Timeline) => void }) {
  const clip = pick(selected, "media")?.clip as MediaClip | undefined;
  return (
    <Panel title="Effects">
      {clip ? (
        <>
          <span className="text-[13px] font-semibold text-text">Speed</span>
          <Segmented label="Speed" value={clip.speed} disabled={readOnly} onChange={(v) => change(updateClip(t, clip.id, { speed: v }))} options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => ({ value: v, label: `${v}×` }))} />
        </>
      ) : (
        <Hint>Select a clip on the timeline to change its speed.</Hint>
      )}
      <Soon items="Speed ramps, freeze frame, reverse, masks, keyframed zoom and pan" />
    </Panel>
  );
}

export function TransitionsPanel({ t, selected, readOnly, change }: { t: Timeline; selected: ClipSpan | null; readOnly: boolean; change: (t: Timeline) => void }) {
  const s = pick(selected, "media");
  const clip = s?.clip as MediaClip | undefined;
  const first = s?.kind === "video" && s.start === 0;
  const value = clip?.transitionIn?.type ?? "none";
  return (
    <Panel title="Transitions">
      {clip && s?.kind === "video" && !first ? (
        <>
          <span className="text-[13px] font-semibold text-text">Into this clip</span>
          <Segmented
            label="Transition"
            value={value}
            disabled={readOnly}
            onChange={(v) => change(updateClip(t, clip.id, { transitionIn: v === "none" ? undefined : { type: v as "fade" | "dissolve", ms: clip.transitionIn?.ms ?? 500 } }))}
            options={[{ value: "none", label: "Cut" }, { value: "fade", label: "Fade through black" }, { value: "dissolve", label: "Dissolve", soon: true }, { value: "slide", label: "Slide", soon: true }, { value: "wipe", label: "Wipe", soon: true }]}
          />
          {clip.transitionIn ? <Slider id="tr-ms" label="Length" value={clip.transitionIn.ms} min={100} max={2000} step={100} onChange={(v) => change(updateClip(t, clip.id, { transitionIn: { ...clip.transitionIn!, ms: v } }))} disabled={readOnly} format={(v) => `${(v / 1000).toFixed(1)} s`} /> : null}
        </>
      ) : (
        <Hint>{first ? "The first clip has nothing before it. Select a later clip on the video track." : "Select a video clip after the first to choose how it comes in."}</Hint>
      )}
    </Panel>
  );
}

const NO_ADJUST = { brightness: 0, contrast: 1, saturation: 1 };

export function AdjustPanel({ t, selected, readOnly, change }: { t: Timeline; selected: ClipSpan | null; readOnly: boolean; change: (t: Timeline) => void }) {
  const clip = pick(selected, "media")?.clip as MediaClip | undefined;
  const a = clip?.adjust ?? NO_ADJUST;
  const set = (patch: Partial<typeof NO_ADJUST>) => clip && change(updateClip(t, clip.id, { adjust: { ...a, ...patch } }));
  return (
    <Panel title="Adjust" right={clip?.adjust ? <Button variant="ghost" size="sm" onClick={() => clip && change(updateClip(t, clip.id, { adjust: undefined }))} disabled={readOnly}>Reset</Button> : null}>
      {clip ? (
        <>
          <Slider id="adj-b" label="Brightness" value={a.brightness} min={-1} max={1} step={0.05} onChange={(v) => set({ brightness: v })} disabled={readOnly} format={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`} />
          <Slider id="adj-c" label="Contrast" value={a.contrast} min={0} max={2} step={0.05} onChange={(v) => set({ contrast: v })} disabled={readOnly} format={(v) => `${Math.round(v * 100)}%`} />
          <Slider id="adj-s" label="Saturation" value={a.saturation} min={0} max={3} step={0.05} onChange={(v) => set({ saturation: v })} disabled={readOnly} format={(v) => `${Math.round(v * 100)}%`} />
        </>
      ) : (
        <Hint>Select a clip on the timeline to adjust its picture.</Hint>
      )}
      <Soon items="Looks (LUTs), green screen, remove background, enhance video, upscale and colour match" />
    </Panel>
  );
}

// ------------------------------------------------------------------ Nelio AI

export interface AiRowInfo { silences: string; fillers: string }

const STEP_ICON: Record<"done" | "active" | "pending", { icon: IconName; tone: string }> = {
  done: { icon: "check", tone: "bg-ok-tint text-ok-text" },
  active: { icon: "refresh", tone: "bg-accent-tint text-accent-text" },
  pending: { icon: "clock", tone: "bg-surface-2 text-muted" },
};

function AiRow({ icon, title, sub, soon, onClick, disabled }: { icon: IconName; title: string; sub: string; soon?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || soon} className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-border bg-surface-1 p-3 text-left text-text disabled:cursor-not-allowed">
      <span aria-hidden="true" className={cn("inline-flex size-9 flex-none items-center justify-center rounded-[14px] bg-ai-tint text-ai-text", soon && "opacity-55")}><Icon name={icon} size={17} /></span>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className={cn("text-sm font-bold", soon && "text-muted")}>{title}</span>
        <span className="text-[12.5px] text-muted">{sub}</span>
      </span>
      {soon ? <Chip icon="clock">Soon</Chip> : null}
    </button>
  );
}

export function AiPanel({ edit, info, enhanceOn, ask, setAsk, estimate, configured, busy, readOnly, onRun, onAccept, onUndo, onDismiss }: {
  edit: AiEditView | null;
  info: AiRowInfo;
  enhanceOn: boolean;
  ask: string;
  setAsk: (v: string) => void;
  estimate: number;
  configured: boolean;
  /** Something is being sent (start, accept or undo). */
  busy: "start" | "accept" | "undo" | null;
  readOnly: boolean;
  onRun: (action: "silences" | "fillers" | "enhance_voice" | "ask") => void;
  onAccept: () => void;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const running = edit?.status === "queued" || edit?.status === "running";
  const preview = edit?.status === "preview";
  const right = running ? <Chip tone="ai" icon="refresh">Working</Chip> : preview ? <Chip tone="blue" icon="eye">Preview</Chip> : <span className="text-[12.5px] font-medium text-muted">Tap to preview</span>;
  const steps = edit?.steps.length ? edit.steps : running ? [{ label: "Read your request", state: "active" as const }] : [];
  const locked = readOnly || running || preview;
  return (
    <Panel title="Nelio AI" right={right}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (ask.trim().length >= 3) onRun("ask"); }}>
        <label htmlFor="ask" className="sr-only">Ask Nelio AI to edit</label>
        <input
          id="ask"
          value={running || preview ? edit?.prompt ?? ask : ask}
          onChange={(e) => setAsk(e.target.value)}
          placeholder="Describe an edit, e.g. make it punchier"
          maxLength={300}
          disabled={locked || !configured}
          className="box-border min-h-[46px] min-w-0 grow rounded-full border-2 border-border bg-surface-1 px-4 py-3 text-sm text-text disabled:opacity-70"
        />
        <Button type="submit" variant="ai" loading={busy === "start" && Boolean(ask.trim())} disabled={locked || !configured || ask.trim().length < 3}>Go</Button>
      </form>

      {running ? (
        <>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0" aria-live="polite">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-3">
                <span aria-hidden="true" className={cn("inline-flex size-8 flex-none items-center justify-center rounded-xl", STEP_ICON[s.state].tone)}><Icon name={STEP_ICON[s.state].icon} size={15} className={s.state === "active" ? "motion-safe:animate-spin" : undefined} /></span>
                <span className="flex min-w-0 flex-col">
                  <span className={cn("text-sm font-bold", s.state === "pending" ? "text-muted" : "text-text")}>{s.label}<span className="sr-only">{s.state === "done" ? ", done" : s.state === "active" ? ", in progress" : ", waiting"}</span></span>
                  {s.detail ? <span className="text-[12.5px] text-muted">{s.detail}</span> : null}
                </span>
              </li>
            ))}
          </ol>
          <Hint>You can keep editing; changes arrive as a preview you can accept or undo.</Hint>
        </>
      ) : preview && edit ? (
        <>
          <div className="flex items-start gap-3 rounded-2xl bg-accent-tint p-3.5">
            <span aria-hidden="true" className="inline-flex size-9 flex-none items-center justify-center rounded-[14px] bg-surface-1 text-accent-text"><Icon name="eye" size={17} /></span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-bold text-text">Preview{edit.change ? `: ${edit.change}` : ""}</span>
              <span className="text-[13px] text-muted">{edit.summary}</span>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" icon="undo" onClick={onUndo} loading={busy === "undo"} disabled={readOnly || busy === "accept"}>Undo</Button>
            <Button variant="primary" icon="check" onClick={onAccept} loading={busy === "accept"} disabled={readOnly || busy === "undo"}>Accept edit</Button>
          </div>
          {edit.actualCredits ? <Hint>{edit.actualCredits} credit{edit.actualCredits === 1 ? "" : "s"} used for this preview.</Hint> : null}
        </>
      ) : (
        <>
          {edit && (edit.status === "declined" || edit.status === "failed") ? (
            <div role="status" className="flex items-start gap-3 rounded-2xl bg-warn-tint p-3.5">
              <Icon name="info" size={17} className="mt-0.5 flex-none text-warn-text" />
              <span className="min-w-0 grow text-[13px] text-text">{edit.summary ?? "Nelio AI couldn’t make that edit."}</span>
              <Button variant="ghost" size="sm" onClick={onDismiss}>OK</Button>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <AiRow icon="scissors" title="Remove silences" sub={info.silences} onClick={() => onRun("silences")} disabled={readOnly || busy !== null} />
            <AiRow icon="type" title="Remove filler words" sub={info.fillers} onClick={() => onRun("fillers")} disabled={readOnly || busy !== null} />
            <AiRow icon="film" title="Auto reframe to 9:16" sub="Keeps the speaker centred" soon />
            <AiRow icon="mic" title="Enhance voice" sub={enhanceOn ? "On · reduces background noise and evens out loudness" : "Reduces background noise and evens out loudness"} onClick={() => onRun("enhance_voice")} disabled={readOnly || busy !== null} />
            <AiRow icon="music" title="Beat-sync cuts to music" sub="Matches cuts to the track" soon />
          </div>
          <Hint>{configured ? `A request costs about ${estimate} credit${estimate === 1 ? "" : "s"}; you only pay for what’s used. The tools above are free.` : "Requests in your own words aren’t switched on for this deployment yet. The tools above still work."}</Hint>
        </>
      )}
    </Panel>
  );
}
