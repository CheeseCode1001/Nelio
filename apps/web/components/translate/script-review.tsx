"use client";

import { editorClock, glossaryMisses, languageName, lineFit, tooLong, type TranslationLine } from "@nelio/domain";
import { Banner, Button, ButtonLink, Chip, Ghost, Icon, KeyValues, ResponsiveDialog, SelectField, cn } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addTermAction, removeTermAction, renderVersionsAction, retryTrackAction, saveLineAction, shortenLinesAction } from "@/lib/actions/translate";
import type { ScriptData } from "@/lib/translate";
import { SCRIPT_SAMPLE } from "./sample";

const SPEAKER = ["text-accent-text", "text-ai-text", "text-ok-text", "text-warn-text"];

/**
 * TR-03 Script review: Filled, Editing a line, Line too long. Every line can be edited before rendering; the
 * glossary keeps brand names and terms as written. Lines appear as each language finishes translating.
 */
export function ScriptReview({ slug, d, base, preview }: { slug?: string; d: ScriptData; base: string; preview?: { editing?: boolean; toolong?: boolean } }) {
  const router = useRouter();
  const [tracks, setTracks] = useState(() => {
    if (!preview?.toolong) return d.tracks;
    return d.tracks.map((t, i) => (i === 0 ? { ...t, lines: t.lines.map((l, j) => (j === 3 ? { ...l, end: l.start + 2000 } : l)) } : t));
  });
  const [lang, setLang] = useState(d.tracks.find((t) => t.state !== "failed")?.language ?? d.tracks[0]?.language ?? "");
  const [editing, setEditing] = useState<string | null>(preview?.editing ? d.tracks[0]?.lines[1]?.key ?? null : null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [term, setTerm] = useState({ term: "", mode: "keep" as "keep" | "fixed", translation: "" });
  const [renderOpen, setRenderOpen] = useState(false);

  const track = tracks.find((t) => t.language === lang) ?? tracks[0];
  const translating = tracks.some((t) => t.state === "queued" || t.state === "translating");
  // While a language is still translating, check again every few seconds.
  useEffect(() => {
    if (!slug || !translating) return;
    const id = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(id);
  }, [slug, translating, router]);

  const long = track ? track.lines.filter((l) => l.target && tooLong(l, track.language)) : [];
  const readyLangs = tracks.filter((t) => t.state !== "queued" && t.state !== "translating" && t.state !== "failed").map((t) => t.language);
  const setLine = (line: TranslationLine) => setTracks((ts) => ts.map((t) => (t.language === lang ? { ...t, lines: t.lines.map((l) => (l.key === line.key ? line : l)) } : t)));

  const save = async (l: TranslationLine) => {
    const text = draft.trim();
    setEditing(null);
    if (!text || text === l.target) return;
    setLine({ ...l, target: text, edited: true });
    if (!slug) return;
    const r = await saveLineAction(slug, d.job.id, lang, l.key, text);
    if (!r.ok) { setLine(l); setError(r.error); }
  };
  const shorten = async () => {
    if (!slug) return setTracks((ts) => ts.map((t) => (t.language === lang ? { ...t, lines: t.lines.map((l) => (long.some((x) => x.key === l.key) ? { ...l, target: "Paie-toi d’abord, dépense sans culpabiliser.", edited: true } : l)) } : t)));
    setBusy("shorten");
    setError(null);
    const r = await shortenLinesAction(slug, d.job.id, lang, long.map((l) => l.key));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    r.lines.forEach(setLine);
  };
  const addTerm = async () => {
    if (!slug) return setTermOpen(false);
    setBusy("term");
    const r = await addTermAction(slug, { term: term.term, mode: term.mode, translations: term.mode === "fixed" ? { [lang]: term.translation } : {} });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setTermOpen(false);
    setTerm({ term: "", mode: "keep", translation: "" });
    router.refresh();
  };
  const removeTerm = async (id: string) => {
    if (!slug) return;
    const r = await removeTermAction(slug, id);
    if (!r.ok) setError(r.error);
    router.refresh();
  };
  const render = async () => {
    if (!slug) return setRenderOpen(false);
    setBusy("render");
    const r = await renderVersionsAction(slug, d.job.id, readyLangs);
    setBusy(null);
    if (!r.ok) { setRenderOpen(false); return setError(r.error); }
    router.push(`${base}/${d.job.id}`);
  };
  const retry = async () => {
    if (!slug || !track) return;
    setBusy("retry");
    const r = await retryTrackAction(slug, d.job.id, track.language);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 text-[13px] font-semibold text-muted"><a href={base} className="tap-target text-muted no-underline hover:text-text">Translate</a> › {d.job.name}</nav>
          <h1 className="m-0 break-words font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">Review script · {d.job.name}</h1>
          <p className="m-0 mt-1.5 text-[15px] text-muted">Edit any line before it’s rendered.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href={`${base}/${d.job.id}`} variant="secondary">Back</ButtonLink>
          <Button arrow onClick={() => setRenderOpen(true)} disabled={!readyLangs.length}>Render {readyLangs.length} language{readyLangs.length === 1 ? "" : "s"}</Button>
        </div>
      </header>

      <div role="tablist" aria-label="Languages" className="tab-scroll w-fit max-w-full gap-0.5 self-start rounded-full border border-border bg-surface-1 p-1">
        {tracks.map((t) => (
          <button key={t.language} type="button" role="tab" aria-selected={t.language === lang} onClick={() => { setLang(t.language); setEditing(null); }} className={cn("inline-flex min-h-10 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border-0 px-4 py-[9px] text-sm font-bold", t.language === lang ? "bg-ink text-on-ink" : "bg-transparent text-muted")}>
            {t.name}
            {t.state === "translating" || t.state === "queued" ? <Icon name="refresh" size={13} className="motion-safe:animate-spin" /> : t.state === "failed" ? <Icon name="alert" size={13} /> : null}
          </button>
        ))}
      </div>

      {error ? <Banner tone="err" title="That didn’t work" text={error} /> : null}
      {track?.state === "failed" ? (
        <Banner tone="err" title={`${track.name} couldn’t be translated`} text={`${track.reason ?? "The translation didn’t finish."} Nothing was charged for it.`} action={<Button variant="secondary" size="sm" onClick={() => void retry()} loading={busy === "retry"}>Try again</Button>} />
      ) : long.length ? (
        <Banner tone="warn" title={long.length === 1 ? "One line runs past its timing" : `${long.length} lines run past their timing`} text="Shorten it yourself, or let Nelio AI shorten it for you." action={<Button variant="secondary" size="sm" onClick={() => void shorten()} loading={busy === "shorten"}>Shorten for me</Button>} />
      ) : null}

      <div className="grid grid-cols-1 items-start gap-3.5 xl:[grid-template-columns:minmax(0,2.2fr)_minmax(0,1fr)]">
        <section aria-label={`Script, ${track?.name ?? ""}`} className="min-w-0 overflow-hidden rounded-[24px] border border-border bg-surface-1">
          <div className="hidden grid-cols-[64px_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-border px-4 py-3 text-xs font-bold uppercase tracking-[0.06em] text-muted md:grid">
            <span>Time</span><span>{languageName(d.job.sourceLanguage)}</span><span>{track?.name}</span>
          </div>
          {track && (track.state === "queued" || track.state === "translating") ? (
            <div role="status" className="flex items-center gap-3 px-4 py-10 text-sm text-muted"><Icon name="refresh" size={16} className="motion-safe:animate-spin" />Nelio AI is translating into {track.name}. Lines appear here when it’s done.</div>
          ) : (
            <ol className="m-0 list-none p-0">
              {track?.lines.map((l) => {
                const fit = lineFit(l, track.language);
                const over = l.target && tooLong(l, track.language);
                const misses = glossaryMisses(l, d.glossary, track.language);
                return (
                  <li key={l.key} className={cn("grid grid-cols-1 gap-2 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[64px_minmax(0,1fr)_minmax(0,1fr)] md:gap-3", over ? "bg-warn-tint" : "")}>
                    <span className="flex gap-2 text-xs md:flex-col md:gap-0.5"><span className="text-muted">{editorClock(l.start)}</span><span className={cn("font-extrabold", SPEAKER[l.speaker % SPEAKER.length])}>S{l.speaker + 1}</span></span>
                    <span className="text-sm text-muted">{l.source}</span>
                    <span className="flex min-w-0 flex-col gap-1">
                      {editing === l.key ? (
                        <textarea
                          autoFocus
                          aria-label={`${track.name} line at ${editorClock(l.start)}`}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onBlur={() => void save(l)}
                          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } if (e.key === "Escape") setEditing(null); }}
                          maxLength={300}
                          rows={2}
                          dir={track.language === "ar" ? "rtl" : undefined}
                          className="box-border min-h-11 w-full resize-y rounded-xl border-2 border-accent bg-surface-1 px-3 py-2 text-sm text-text"
                        />
                      ) : (
                        <button type="button" onClick={() => { setEditing(l.key); setDraft(l.target); }} dir={track.language === "ar" ? "rtl" : undefined} className="cursor-text border-0 bg-transparent p-0 text-left text-sm font-semibold text-text">{l.target || "—"}</button>
                      )}
                      {over ? <span className="inline-flex items-center gap-1 text-xs font-bold text-warn-text"><Icon name="alert" size={12} />{(fit.overMs / 1000).toFixed(1)} s too long for its slot</span> : null}
                      {misses.length ? <span className="text-xs font-bold text-err-text">Glossary: keep {misses.join(", ")}</span> : null}
                      {l.edited ? <span className="text-xs text-muted">Edited</span> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section aria-label="Glossary" className="flex min-w-0 flex-col gap-3 rounded-[24px] border border-border bg-surface-1 p-[18px]">
          <div className="flex items-center gap-2.5"><h3 className="m-0 font-display text-[17px] font-bold text-text">Glossary</h3><span className="grow" /><Button variant="secondary" size="sm" icon="plus" onClick={() => setTermOpen(true)}>Add</Button></div>
          {d.glossary.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {d.glossary.map((g) => (
                <li key={g.id} className="flex items-center gap-2 rounded-2xl border border-border px-3 py-2.5">
                  <span className="flex min-w-0 grow flex-col">
                    <span className="truncate text-sm font-bold text-text">{g.term}</span>
                    <span className="text-xs text-muted">{g.mode === "keep" ? "Never translated" : `→ ${g.translations[lang] ?? "not set for this language"}`}</span>
                  </span>
                  <Chip tone={g.mode === "keep" ? "neutral" : "blue"}>{g.mode === "keep" ? "Keep" : "Fixed"}</Chip>
                  <button type="button" aria-label={`Remove ${g.term}`} onClick={() => void removeTerm(g.id)} className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted"><Icon name="x" size={14} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="m-0 text-sm text-muted">No terms yet.</p>}
          <p className="m-0 text-[12.5px] text-muted">Brand names and terms you add here stay exactly as written in new translations.</p>
        </section>
      </div>

      <ResponsiveDialog open={termOpen} onOpenChange={setTermOpen} title="Add to glossary" maxWidth={440}>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-text">Term
          <input value={term.term} onChange={(e) => setTerm({ ...term, term: e.target.value })} maxLength={60} placeholder="Nelio" className="box-border min-h-11 rounded-xl border-2 border-border bg-surface-1 px-3 text-sm text-text" />
        </label>
        <SelectField label="How" name="mode" value={term.mode} onChange={(e) => setTerm({ ...term, mode: e.target.value as "keep" | "fixed" })} options={[{ value: "keep", label: "Keep as written" }, { value: "fixed", label: `Always translate one way (${track?.name ?? ""})` }]} />
        {term.mode === "fixed" ? (
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-text">In {track?.name}
            <input value={term.translation} onChange={(e) => setTerm({ ...term, translation: e.target.value })} maxLength={60} className="box-border min-h-11 rounded-xl border-2 border-border bg-surface-1 px-3 text-sm text-text" />
          </label>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button variant="ghost" onClick={() => setTermOpen(false)}>Cancel</Button>
          <Button onClick={() => void addTerm()} loading={busy === "term"} disabled={!term.term.trim() || (term.mode === "fixed" && !term.translation.trim())}>Add</Button>
        </div>
      </ResponsiveDialog>

      <ResponsiveDialog open={renderOpen} onOpenChange={setRenderOpen} title={`Render ${readyLangs.length} languages?`} maxWidth={460} hideTitle>
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-[16px] bg-accent-tint text-accent-text"><Icon name="film" size={22} /></span>
          <h2 className="m-0 font-display text-[26px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text">Render {readyLangs.length} language{readyLangs.length === 1 ? "" : "s"}?</h2>
          <p className="m-0 text-sm text-muted">Each becomes a video with its subtitles burned in. You can also download the subtitles as a file.</p>
        </div>
        <KeyValues pairs={[["Languages", readyLangs.map(languageName).join(", ")], ["Estimated", `≈ ${Math.round(d.renderEstimate * readyLangs.length)} credits`]]} />
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button variant="ghost" onClick={() => setRenderOpen(false)}>Cancel</Button>
          <Button variant="cta" arrow onClick={() => void render()} loading={busy === "render"}>Render</Button>
        </div>
        <p className="m-0 text-center text-[13px] text-muted">You’ll see the actual cost when it’s done; if one fails, its credits come back.</p>
      </ResponsiveDialog>
    </div>
  );
}

export function ScriptReviewLoading() {
  return <Ghost><ScriptReview d={SCRIPT_SAMPLE} base="#" /></Ghost>;
}
