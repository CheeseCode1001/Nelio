"use client";

import { editorClock, languageName, translateEstimate } from "@nelio/domain";
import { Banner, Button, Chip, Icon, KeyValues, ResponsiveDialog, cn } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { startTranslationAction } from "@/lib/actions/translate";
import type { NewTranslationData } from "@/lib/translate";

const Card = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-3.5 rounded-[24px] border border-border bg-surface-1 p-[18px]">
    <div className="flex items-center gap-2.5"><h3 className="m-0 font-display text-[17px] font-bold text-text">{title}</h3><span className="grow" />{right}</div>
    {children}
  </section>
);

const HOW = [
  { key: "subtitles", label: "Subtitles", sub: "Captions in the new language", soon: false },
  { key: "dub_preset", label: "Dub, preset voice", sub: "New voice track", soon: true },
  { key: "dub_voice", label: "Dub, original voice", sub: "Each speaker sounds like themselves", soon: true },
  { key: "dub_lipsync", label: "Dub with lip sync", sub: "Mouths match the new audio", soon: true },
];

/**
 * TR-02 New translation (subtitles): the video, the languages (only pairs that passed the benchmark can be
 * picked; the rest say "Coming soon"), how (dubbing levels arrive in 5S), the estimate, then Start.
 */
export function NewTranslation({ slug, d, base, preview }: { slug?: string; d: NewTranslationData; base: string; preview?: { estimate?: boolean } }) {
  const router = useRouter();
  const [langs, setLangs] = useState<string[]>(preview ? ["fr", "es", "de"] : []);
  const [confirm, setConfirm] = useState(Boolean(preview?.estimate));
  const [pickVideo, setPickVideo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(d.videoError);
  const v = d.video;
  const estimate = v ? translateEstimate(v.durationMs, langs.length) : 0;
  const ready = d.languages.filter((l) => l.ready);
  const soon = d.languages.filter((l) => !l.ready);
  const toggle = (code: string) => setLangs((x) => (x.includes(code) ? x.filter((c) => c !== code) : x.length >= 10 ? x : [...x, code]));

  const start = async () => {
    if (!v || !langs.length) return;
    if (!slug) return setConfirm(false);
    setBusy(true);
    setError(null);
    const r = await startTranslationAction(slug, v.id, langs);
    setBusy(false);
    if (!r.ok) { setConfirm(false); return setError(r.error); }
    router.push(`${base}/${r.jobId}/script`);
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="min-w-0">
        <nav aria-label="Breadcrumb" className="mb-2 text-[13px] font-semibold text-muted"><a href={base} className="tap-target text-muted no-underline hover:text-text">Translate</a> › New</nav>
        <h1 className="m-0 font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">New translation</h1>
      </header>
      {error ? <Banner tone="err" title="Can’t translate this" text={error} /> : null}
      <div className="grid grid-cols-1 items-start gap-3.5 lg:[grid-template-columns:minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <Card title="1 · Video">
            {v ? (
              <div className="flex items-center gap-3">
                <span className="relative block h-[72px] w-12 flex-none overflow-hidden rounded-xl bg-violet">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                  {v.posterUrl ? <img src={v.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                </span>
                <div className="flex min-w-0 grow flex-col">
                  <h3 className="m-0 truncate font-display text-[16px] font-bold text-text">{v.name}</h3>
                  <span className="text-[13px] text-muted">{editorClock(v.durationMs)} · {languageName(v.language)} · {v.speakers} speaker{v.speakers === 1 ? "" : "s"} found</span>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setPickVideo(true)} disabled={d.videos.length < 2}>Change</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <p className="m-0 grow text-sm text-muted">{d.videos.length ? "Pick a video with speech to translate." : "No processed videos with speech yet. Upload one in the Clipping Studio first."}</p>
                {d.videos.length ? <Button variant="secondary" size="sm" onClick={() => setPickVideo(true)}>Pick a video</Button> : null}
              </div>
            )}
          </Card>
          <Card title="2 · Languages" right={<span className="text-[12.5px] font-medium text-muted">{langs.length} selected</span>}>
            <span className="text-[13px] font-semibold text-text">Translate into</span>
            <div role="group" aria-label="Languages" className="flex flex-wrap gap-2">
              {ready.map((l) => {
                const on = langs.includes(l.code);
                return (
                  <button key={l.code} type="button" aria-pressed={on} onClick={() => toggle(l.code)} disabled={!v} className={cn("inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-2 px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50", on ? "border-accent bg-accent-tint text-accent-text" : "border-border bg-surface-1 text-text")}>
                    {on ? <Icon name="check" size={14} /> : null}{l.name}
                  </button>
                );
              })}
            </div>
            {soon.length ? <p className="m-0 text-[12.5px] text-muted">Coming soon: {soon.map((l) => l.name).join(", ")}. A language opens once it passes our translation quality check.</p> : null}
          </Card>
          <Card title="3 · How">
            <div role="radiogroup" aria-label="How" className="flex flex-col gap-2">
              {HOW.map((h) => (
                <label key={h.key} className={cn("flex min-h-12 items-center gap-3 rounded-2xl border px-3.5 py-2.5", h.key === "subtitles" ? "border-accent bg-accent-tint" : "border-border", h.soon ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                  <input type="radio" name="how" value={h.key} checked={h.key === "subtitles"} disabled={h.soon} readOnly className="size-4 accent-[var(--color-accent)]" />
                  <span className="flex min-w-0 grow flex-col"><span className="text-sm font-bold text-text">{h.label}</span><span className="text-[12.5px] text-muted">{h.sub}</span></span>
                  {h.soon ? <Chip icon="clock">Soon</Chip> : null}
                </label>
              ))}
            </div>
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-3.5">
          <Card title="Speakers">
            {v ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {Array.from({ length: v.speakers }, (_, i) => (
                  <li key={i} className="flex items-center gap-3">
                    <span className="inline-flex size-9 flex-none items-center justify-center rounded-full bg-yellow font-display text-sm font-extrabold text-outline">{i + 1}</span>
                    <span className="flex min-w-0 grow flex-col"><span className="text-sm font-bold text-text">Speaker {i + 1}</span><span className="text-[12.5px] text-muted">Subtitled in each language</span></span>
                  </li>
                ))}
              </ul>
            ) : <p className="m-0 text-sm text-muted">Speakers appear once you pick a video.</p>}
          </Card>
          <Card title="Estimate">
            <KeyValues pairs={[["Length", v ? `${editorClock(v.durationMs)} × ${langs.length} language${langs.length === 1 ? "" : "s"}` : "—"], ["Subtitles", `≈ ${estimate} credit${estimate === 1 ? "" : "s"}`]]} />
            <p className="m-0 text-[12.5px] text-muted">Rendering each language as a video is estimated separately when you render.</p>
            <Button variant="cta" arrow onClick={() => setConfirm(true)} disabled={!v || !langs.length}>Review script</Button>
          </Card>
        </div>
      </div>

      <ResponsiveDialog open={confirm} onOpenChange={setConfirm} title={`Translate into ${langs.length} language${langs.length === 1 ? "" : "s"}?`} maxWidth={460} hideTitle>
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-[16px] bg-accent-tint text-accent-text"><Icon name="globe" size={22} /></span>
          <h2 className="m-0 font-display text-[26px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text">Translate into {langs.length} language{langs.length === 1 ? "" : "s"}?</h2>
          <p className="m-0 text-sm text-muted">Subtitles in each language, for you to review.</p>
        </div>
        <KeyValues pairs={[["Languages", langs.map(languageName).join(", ")], ["Estimated", `≈ ${estimate} credit${estimate === 1 ? "" : "s"}`]]} />
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="cta" arrow onClick={() => void start()} loading={busy}>Start</Button>
        </div>
        <p className="m-0 text-center text-[13px] text-muted">If it fails, the credits come back.</p>
      </ResponsiveDialog>

      <ResponsiveDialog open={pickVideo} onOpenChange={setPickVideo} title="Pick a video" maxWidth={520}>
        <ul className="m-0 flex max-h-[360px] list-none flex-col gap-2 overflow-y-auto p-0">
          {d.videos.map((x) => (
            <li key={x.id}>
              <a href={`${base}/new?asset=${x.id}`} className="flex items-center gap-3 rounded-row border border-border bg-surface-1 p-2.5 text-text no-underline">
                <span className="relative block h-12 w-[72px] flex-none overflow-hidden rounded-xl bg-violet">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                  {x.posterUrl ? <img src={x.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                </span>
                <span className="flex min-w-0 grow flex-col"><span className="truncate text-sm font-bold">{x.title}</span><span className="text-[12.5px] text-muted">{editorClock(x.durationMs)}</span></span>
                {x.id === v?.id ? <Chip tone="blue">Picked</Chip> : <Icon name="chev" size={16} className="text-muted" />}
              </a>
            </li>
          ))}
        </ul>
        <Button variant="ghost" onClick={() => setPickVideo(false)}>Close</Button>
      </ResponsiveDialog>
    </div>
  );
}
