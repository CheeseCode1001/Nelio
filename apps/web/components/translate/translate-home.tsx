import { Banner, ButtonLink, Chip, Ghost, Icon, Motion, PageHead, Sticker, cn, type IconName, type Tone } from "@nelio/ui";
import type { JobCard, TrackRow } from "@/lib/translate";
import { HOME_SAMPLE } from "./sample";

/** The language chips on a card: FR ✓, ES ⟳, YO ! */
const CHIP: Record<TrackRow["state"], { tone: Tone; icon: IconName }> = {
  queued: { tone: "neutral", icon: "clock" },
  translating: { tone: "blue", icon: "refresh" },
  ready: { tone: "blue", icon: "pen" },
  rendering: { tone: "blue", icon: "refresh" },
  rendered: { tone: "ok", icon: "check" },
  failed: { tone: "err", icon: "alert" },
  render_failed: { tone: "err", icon: "alert" },
};

export function LanguageChip({ t }: { t: TrackRow }) {
  return <Chip tone={CHIP[t.state].tone} icon={CHIP[t.state].icon}><span aria-label={`${t.name}: ${t.label}`}>{t.language.toUpperCase()}</span></Chip>;
}

/**
 * TR-01 Translate home: Filled, Empty and Loading. Subtitles are real in 4S; dubbing (preset voice, your own
 * voice, lip sync) arrives with the consent registry in 5S, so the copy and the consent note say "soon" (D-4S-9).
 */
export function TranslateHome({ jobs, languagesReady, base }: { jobs: JobCard[]; languagesReady: number; base: string }) {
  const head = <PageHead eyebrow="Voice and video" title="Translate" sub="Subtitle any video in other languages. Dubbing comes soon." actions={<ButtonLink href={`${base}/new`} icon="plus">New translation</ButtonLink>} />;
  if (!jobs.length) {
    return (
      <Motion className="flex flex-col gap-5">
        <div data-enter="">{head}</div>
        <div data-enter="" className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-border px-6 py-12 text-center">
          <span className="inline-flex size-16 items-center justify-center rounded-[22px] bg-accent-tint text-accent-text"><Icon name="globe" size={30} /></span>
          <h2 className="m-0 font-display text-[23px] font-extrabold text-text">Reach people in their language</h2>
          <p className="m-0 max-w-[460px] text-sm text-muted">Pick a video and the languages you want. Nelio AI writes the subtitles, and you check every line before it’s rendered.</p>
          <ButtonLink href={`${base}/new`} variant="cta" arrow>New translation</ButtonLink>
        </div>
      </Motion>
    );
  }
  return (
    <Motion className="flex flex-col gap-5">
      <div data-enter="">{head}</div>
      <section data-enter="" className="flex flex-col items-start gap-3 rounded-card border-2 border-outline bg-surface-1 p-6 md:p-8">
        <Sticker fill="lime" rotate={-3} size={13}>{languagesReady} languages</Sticker>
        <h2 className="m-0 font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">Say it in their language.</h2>
        <p className="m-0 text-[15px] text-muted">Subtitles in {languagesReady} languages, each checked against our quality bar. Dubbing in your own voice comes soon.</p>
        <ButtonLink href={`${base}/new`} variant="lime" arrow>New translation</ButtonLink>
      </section>
      <section data-enter="" className="flex flex-col gap-3">
        <h3 className="m-0 font-display text-[17px] font-bold text-text">Your translations</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {jobs.map((j) => (
            <article key={j.id} className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface-1 p-4">
              <div className="flex items-start gap-3">
                <span className="relative block h-[72px] w-12 flex-none overflow-hidden rounded-xl bg-violet">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                  {j.posterUrl ? <img src={j.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                </span>
                <div className="flex min-w-0 grow flex-col">
                  <h3 className="m-0 truncate font-display text-[16px] font-bold text-text">{j.name}</h3>
                  <span className="text-[13px] text-muted">Subtitles</span>
                </div>
                <ButtonLink href={`${base}/${j.id}`} variant="secondary" size="sm">Open</ButtonLink>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {j.tracks.map((t) => <LanguageChip key={t.language} t={t} />)}
                <span className="grow" />
                <span className={cn("text-[12.5px] font-medium", /attention/.test(j.status) ? "text-err-text" : "text-muted")}>{j.status}</span>
              </div>
            </article>
          ))}
        </div>
      </section>
      <div data-enter="">
        <Banner tone="blue" title="Dubbing in someone’s own voice will need their consent" text="Dubbing arrives soon. Speakers who haven’t shared their voice will be dubbed with a preset voice instead." />
      </div>
    </Motion>
  );
}

export function TranslateHomeLoading() {
  return <Ghost><TranslateHome jobs={HOME_SAMPLE.jobs} languagesReady={HOME_SAMPLE.languagesReady} base="#" /></Ghost>;
}
