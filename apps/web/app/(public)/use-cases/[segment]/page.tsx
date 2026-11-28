import { Bubble, ButtonLink, Illustration, photoSrc, type IconName, type PhotoKey, type Tone } from "@nelio/ui";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Big, Highlight, Section } from "@/components/public/blocks";

export const metadata: Metadata = { title: "Nelio for agencies" };

const FEATURES: { icon: IconName; tone: Tone; title: string; text: string; photo: PhotoKey }[] = [
  { icon: "grid", tone: "blue", title: "Client workspaces", photo: "s5", text: "Fully isolated accounts, content, licenses and spend." },
  { icon: "check", tone: "warn", title: "Client approval portal", photo: "p10", text: "Clients approve each platform from their phone." },
  { icon: "users", tone: "ai", title: "Team roles", photo: "s2", text: "Owners, admins, managers, editors, viewers, client approvers." },
  { icon: "list", tone: "lime", title: "Audit log", photo: "s14", text: "Who approved what, which revision, when." },
  { icon: "wallet", tone: "ok", title: "Spend limits per client", photo: "s7", text: "Work pauses instead of overspending." },
  { icon: "chart", tone: "blue", title: "Cross-client overview", photo: "s6", text: "What’s waiting on whom, across clients." },
];

/** "Who it's for" cards (dark-default refresh, 28 Nov 2026). Creators and Businesses have no page of their own yet (B-16), so they lead to sign-up as drawn. */
const SEGMENTS: { title: string; text: string; photo: PhotoKey; href: string }[] = [
  { title: "Creators", text: "Turn every long video into a week of shorts, on your own schedule.", photo: "p6", href: "/signup" },
  { title: "Businesses", text: "Product demos, tutorials and customer stories, cut and posted for you.", photo: "s6", href: "/signup" },
  { title: "Agencies", text: "Client workspaces, approvals from a phone, and spend caps per client.", photo: "s11", href: "/signup" },
];

/* eslint-disable @next/next/no-img-element -- design photos, fixed crops */
function Pic({ k, className }: { k: PhotoKey; className?: string }) {
  return <img src={photoSrc(k)} alt="" aria-hidden="true" loading="lazy" className={className ?? "absolute inset-0 size-full object-cover object-center"} />;
}
/* eslint-enable @next/next/no-img-element */

/**
 * M-03 Use cases. The board draws Agencies; Creators and Businesses have no approved copy yet (B-16), so their
 * addresses are not live and the segment tabs are left out until they do.
 */
export default async function UseCasePage({ params }: { params: Promise<{ segment: string }> }) {
  const { segment } = await params;
  if (segment !== "agencies") notFound();
  return (
    <>
      <Section>
        <div className="flex flex-wrap items-center gap-10">
          <div data-enter="" className="flex flex-[1_1_520px] flex-col gap-5">
            <Big size={64}>Run every client <Highlight>from one place</Highlight></Big>
            <p className="m-0 text-[17px] leading-[1.55] text-muted md:text-[19px]">Separate client workspaces, client logins and per-platform approvals, with an audit trail for every decision.</p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/signup" variant="cta" size="lg" arrow>Start agency trial</ButtonLink>
            </div>
          </div>
          <div className="relative flex min-w-0 flex-[1_1_420px] justify-center">
            <div role="img" aria-label="Agency team members and creators" className="relative mx-auto w-full max-w-[460px]">
              <div className="grid grid-cols-2 gap-3.5">
                {(["p9", "p6", "p10", "p8"] as const).map((k) => (
                  <div key={k} className="relative aspect-[4/5] overflow-hidden rounded-[22px] border-2 border-white/15 bg-surface-3"><Pic k={k} /></div>
                ))}
              </div>
              <div className="absolute -bottom-7 -left-6 z-[2]"><Illustration name="clients" width={170} /></div>
            </div>
          </div>
        </div>
      </Section>
      <Section>
        <div data-reveal="" className="flex flex-col items-center gap-3 text-center">
          <span className="text-xs font-extrabold uppercase tracking-[0.08em] text-accent-text">Who it’s for</span>
          <Big as="h2" size={48} mobile={30}>One studio, three ways to work.</Big>
        </div>
        <div className="grid gap-[18px] [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
          {SEGMENTS.map((g) => (
            <Link key={g.title} href={g.href} data-reveal="" className="relative block aspect-[3/4] overflow-hidden rounded-[26px] border border-border bg-surface-3 no-underline">
              <Pic k={g.photo} />
              <div className="absolute inset-x-3 bottom-3 flex flex-col gap-1.5 rounded-[18px] bg-[rgba(11,11,20,0.58)] p-4 backdrop-blur-[14px]">
                <span className="font-display text-xl font-extrabold text-white">{g.title}</span>
                <span className="text-[13.5px] leading-[1.45] text-white/85">{g.text}</span>
                <span className="mt-1 inline-flex w-fit items-center gap-1.5 text-[13px] font-bold text-white">See how →</span>
              </div>
            </Link>
          ))}
        </div>
      </Section>
      <Section tone="s2">
        <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
          {FEATURES.map((f) => (
            <div key={f.title} data-reveal="" className="flex min-w-0 flex-col gap-3 rounded-[24px] border border-border bg-surface-1 p-2">
              <div className="relative aspect-video overflow-hidden rounded-2xl bg-surface-3"><Pic k={f.photo} /></div>
              <div className="flex items-start gap-3 px-1.5 pb-1.5 pt-1">
                <Bubble icon={f.icon} tone={f.tone} size={40} />
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="m-0 font-display text-lg font-bold leading-[1.25] text-text">{f.title}</h3>
                  <p className="m-0 text-sm leading-[1.55] text-muted">{f.text}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

export function generateStaticParams() {
  return [{ segment: "agencies" }];
}
