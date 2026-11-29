import { Banner, ButtonLink, Card, CardTitle, Icon, Illustration, Row, RowList, Sticker, photoSrc, type IconName, type PhotoKey } from "@nelio/ui";
import type { Metadata } from "next";
import { Big, Eyebrow, Highlight, Section, SectionHeading, SplitHero } from "@/components/public/blocks";

export const metadata: Metadata = { title: "Licensing & creator partners" };

const STEPS: { fill: string; sticker: "lime" | "yellow" | "cyan" | "pink"; icon: IconName; photo: PhotoKey; position: string; title: string; text: string }[] = [
  { fill: "#B6F24A", sticker: "lime", icon: "shield", photo: "p9", position: "center 25%", title: "Verify ownership", text: "Sign in with your platform to prove the channel is yours." },
  { fill: "#FFD43B", sticker: "yellow", icon: "file", photo: "s5", position: "center", title: "Set allowed uses", text: "Clips, compilations, platforms, attribution, expiry." },
  { fill: "#59D8FF", sticker: "cyan", icon: "eye", photo: "p8", position: "center 25%", title: "See every use", text: "Every clip made from your videos, and where it went." },
  { fill: "#FF4FB8", sticker: "pink", icon: "x", photo: "s10", position: "center", title: "Revoke instantly", text: "New use stops at once; published posts get flagged." },
];

/** M-05 Licensing & Creator Partners. Paid licensing and payouts stay "coming later" (D-15). */
export default function LicensingPage() {
  return (
    <>
      {/* Hero (canvas refresh of 29 Nov 2026): the split hero with the licensing illustration on the photo. */}
      <SplitHero
        photo={photoSrc("p1")}
        position="center 30%"
        label="A creator who licenses his videos"
        minH={520}
        corner={
          <div className="absolute bottom-1.5 right-2 z-[2] md:bottom-3.5 md:right-[18px]">
            <Illustration name="licenses" width={110} className="md:hidden" />
            <Illustration name="licenses" width={170} className="hidden md:block" />
          </div>
        }
      >
        <Sticker fill="cyan" rotate={-3} icon="shield">For content owners</Sticker>
        <Big size={58} mobile={36} className="text-white">Get clipped, <Highlight>on your terms</Highlight></Big>
        <p className="m-0 text-[17px] leading-[1.55] text-[#A1A3AA]">Verify your channel, choose what people may do with your videos, see every use and revoke any time. Free, no subscription.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/creators/join" variant="cta" size="lg" arrow>Join free as a content owner</ButtonLink>
          <ButtonLink href="#how" variant="secondary" size="lg">How licensing works</ButtonLink>
        </div>
      </SplitHero>
      {/* How it works (canvas refresh of 29 Nov 2026): photo step cards; they scroll sideways on phones. */}
      <Section tone="s2" className="scroll-mt-20">
        <div data-reveal="" className="flex flex-col items-center gap-3 text-center">
          <Eyebrow>How it works</Eyebrow>
          <SectionHeading size={48}><span id="how" className="scroll-mt-20">You stay in control of every clip.</span></SectionHeading>
        </div>
        <div role="group" aria-label="Steps, scroll sideways for more" tabIndex={0} className="-mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-1.5 md:mx-0 md:grid md:gap-[18px] md:overflow-visible md:px-0 md:pb-0 md:[grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          {STEPS.map((s, i) => (
            <div key={s.title} data-reveal="" className="flex w-[264px] min-w-0 flex-none snap-start flex-col gap-3.5 rounded-[26px] border border-border bg-surface-1 px-2 pb-[18px] pt-2 md:w-auto">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[20px] bg-surface-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- design photo, fixed crop */}
                <img src={photoSrc(s.photo)} alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 size-full object-cover" style={{ objectPosition: s.position }} />
                <span className="absolute left-3 top-3"><Sticker fill={s.sticker} rotate={-3} size={12}>Step {i + 1}</Sticker></span>
                <span aria-hidden="true" className="absolute bottom-3 left-3 inline-flex size-11 items-center justify-center rounded-[14px] border-2 border-outline text-outline" style={{ background: s.fill }}><Icon name={s.icon} size={22} strokeWidth={2.4} /></span>
              </div>
              <div className="flex flex-col gap-1.5 px-2.5">
                <h3 className="m-0 font-display text-[19px] font-bold leading-[1.25] text-text">{s.title}</h3>
                <p className="m-0 text-sm leading-[1.55] text-muted">{s.text}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr))] md:gap-4">
          <Banner tone="blue" title="Paid licensing and payouts are coming later" text="We’ll open them once legal, tax and payment requirements are met." />
          <Card>
            <CardTitle>What we never do</CardTitle>
            <RowList>
              {["Treat public videos as licensed", "Assume silence means yes", "Ignore third-party music or footage"].map((t) => (
                <Row key={t} title={t} left={<span className="text-err-text"><Icon name="x" size={18} /></span>} />
              ))}
            </RowList>
          </Card>
        </div>
      </Section>
    </>
  );
}
