"use client";

import { languageName } from "@nelio/domain";
import { Banner, Button, ButtonLink, Chip, GlassChip, Ghost, Icon, PlayDisc, ShortFrame, Switch, cn, type IconName, type Tone } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { renderVersionsAction } from "@/lib/actions/translate";
import type { TrackRow, VersionsData } from "@/lib/translate";
import { VERSIONS_SAMPLE } from "./sample";

const STATE: Record<TrackRow["state"], { tone: Tone; icon: IconName }> = {
  queued: { tone: "neutral", icon: "clock" },
  translating: { tone: "blue", icon: "refresh" },
  ready: { tone: "blue", icon: "pen" },
  rendering: { tone: "blue", icon: "refresh" },
  rendered: { tone: "ok", icon: "check" },
  failed: { tone: "err", icon: "alert" },
  render_failed: { tone: "err", icon: "alert" },
};

/**
 * TR-04 Language versions: Filled, Rendering, One language failed (refunded). Each language is a video with its
 * subtitles burned in, or a subtitle file. Publishing per language arrives with the calendar (Milestone 6).
 */
export function Versions({ slug, d, base, editorBase }: { slug?: string; d: VersionsData; base: string; editorBase?: string }) {
  const router = useRouter();
  const [sel, setSel] = useState(d.tracks[0]?.language ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cur = d.tracks.find((t) => t.language === sel) ?? d.tracks[0];
  const working = d.tracks.some((t) => t.state === "rendering" || t.state === "translating" || t.state === "queued");
  const failed = d.tracks.find((t) => t.state === "render_failed");
  useEffect(() => {
    if (!slug || !working) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [slug, working, router]);

  const render = async (language: string) => {
    if (!slug) return;
    setBusy(language);
    setError(null);
    const r = await renderVersionsAction(slug, d.job.id, [language]);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 text-[13px] font-semibold text-muted"><a href={base} className="tap-target text-muted no-underline hover:text-text">Translate</a> › {d.job.name}</nav>
          <h1 className="m-0 break-words font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">{d.job.name} · languages</h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href={`${base}/${d.job.id}/script`} variant="secondary" icon="pen">Review script</ButtonLink>
          <ButtonLink href={`${base}/new?asset=${d.job.assetId}`} variant="secondary" icon="plus">Add language</ButtonLink>
        </div>
      </header>
      {error ? <Banner tone="err" title="That didn’t work" text={error} /> : null}
      {failed ? <Banner tone="err" title={`${failed.name} couldn’t be rendered`} text={`${failed.reason ?? "The render didn’t finish."} ${failed.credits} credit${failed.credits === 1 ? " is" : "s are"} back.`} action={<ButtonLink href={`${base}/${d.job.id}/script`} variant="secondary" size="sm">Fix line</ButtonLink>} /> : null}

      <div className="grid grid-cols-1 items-start gap-3.5 lg:[grid-template-columns:minmax(0,300px)_minmax(0,1fr)]">
        <ShortFrame
          label="Language preview"
          className="mx-auto max-w-[300px]"
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
          media={d.job.posterUrl ? <img src={d.job.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
          hook={cur?.firstLine ?? null}
          hookStyle={{ fontSize: 13 }}
          chips={cur ? <GlassChip icon="globe">{cur.language.toUpperCase()} · {cur.name}</GlassChip> : null}
          center={cur?.downloadUrl ? <a href={cur.downloadUrl} aria-label={`Play the ${cur.name} version`}><PlayDisc /></a> : undefined}
          title={cur ? `${d.job.name} · ${cur.name}` : d.job.name}
          meta="Subtitles burned in"
        />
        <div className="flex min-w-0 flex-col gap-3.5">
          <section aria-label="Versions" className="flex flex-col gap-2.5 rounded-[24px] border border-border bg-surface-1 p-[18px]">
            <div className="flex items-center gap-2.5"><h3 className="m-0 font-display text-[17px] font-bold text-text">Versions</h3><span className="grow" /><span className="text-[12.5px] font-medium text-muted">Original and its languages</span></div>
            <div className="flex items-center gap-3 rounded-2xl border border-border px-3.5 py-3">
              <span className="w-9 text-xs font-extrabold text-muted">{d.job.sourceLanguage.slice(0, 2).toUpperCase()}</span>
              <span className="grow text-sm font-bold text-text">{languageName(d.job.sourceLanguage)} · original</span>
              <Chip tone="ok" icon="check">Ready</Chip>
            </div>
            {d.tracks.map((t) => (
              <div key={t.language} className={cn("flex flex-wrap items-center gap-3 rounded-2xl border px-3.5 py-3", t.language === cur?.language ? "border-accent" : "border-border")}>
                <button type="button" onClick={() => setSel(t.language)} aria-pressed={t.language === cur?.language} className="flex min-w-0 grow cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left text-text">
                  <span className="w-9 text-xs font-extrabold text-muted">{t.language.toUpperCase()}</span>
                  <span className="truncate text-sm font-bold">{t.name}</span>
                </button>
                <Chip tone={STATE[t.state].tone} icon={STATE[t.state].icon}>{t.label}</Chip>
                <span className="flex flex-wrap gap-1.5">
                  {t.state === "rendered" ? (
                    <>
                      {t.downloadUrl ? <ButtonLink href={t.downloadUrl} download size="sm" variant="secondary" icon="download">Video</ButtonLink> : <Button size="sm" variant="secondary" icon="download" disabled>Video</Button>}
                      <ButtonLink href={t.srtHref} size="sm" variant="ghost" icon="file">Subtitles</ButtonLink>
                      <Button size="sm" variant="ghost" icon="calendar" disabled title="Scheduling arrives with publishing">Schedule · soon</Button>
                    </>
                  ) : t.state === "ready" ? (
                    <>
                      <Button size="sm" icon="film" onClick={() => void render(t.language)} loading={busy === t.language}>Render</Button>
                      <ButtonLink href={t.srtHref} size="sm" variant="ghost" icon="file">Subtitles</ButtonLink>
                    </>
                  ) : t.state === "render_failed" ? (
                    <Button size="sm" variant="secondary" icon="refresh" onClick={() => void render(t.language)} loading={busy === t.language}>Retry</Button>
                  ) : t.state === "failed" ? (
                    <ButtonLink href={`${base}/${d.job.id}/script`} size="sm" variant="secondary">Try again</ButtonLink>
                  ) : null}
                </span>
              </div>
            ))}
          </section>
          <section aria-label="Publish" className="flex flex-col gap-3 rounded-[24px] border border-border bg-surface-1 p-[18px]">
            <div className="flex items-center gap-2.5"><h3 className="m-0 font-display text-[17px] font-bold text-text">Publish</h3><span className="grow" /><Chip icon="clock">Coming soon</Chip></div>
            <Switch id="pub-lang" label="Post each language to the matching audience" sub="Uses platform language targeting where available. Arrives with publishing." checked={false} disabled />
            <Switch id="pub-label" label="Label as AI-translated" sub="Added to the post when publishing arrives. Required for dubs; recommended for subtitles." checked disabled />
            {cur?.editorProjectId && editorBase ? <ButtonLink href={`${editorBase}/${cur.editorProjectId}`} variant="secondary" icon="file" className="self-start">Open in Editor</ButtonLink> : null}
          </section>
        </div>
      </div>
      {working ? <span className="sr-only" role="status">Rendering. This page updates by itself.</span> : null}
      {!d.tracks.length ? <p className="m-0 text-sm text-muted"><Icon name="info" size={14} /> No languages yet.</p> : null}
    </div>
  );
}

export function VersionsLoading() {
  return <Ghost><Versions d={VERSIONS_SAMPLE} base="#" /></Ghost>;
}
