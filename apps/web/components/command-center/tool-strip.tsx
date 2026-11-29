import { isBuilt, screen, type ScreenId } from "@nelio/config";
import { SoftChip, Sticker, cn, photoSrc, type PhotoKey } from "@nelio/ui";
import Link from "next/link";

/**
 * "Create something" (APP-01, dark-default refresh of 28 Nov 2026): the Studio tools as picture cards.
 * A tool whose screens aren't built yet shows "Coming later" and no link instead of the board's New / Beta
 * sticker, so nothing on the Command Center promises a tool that doesn't work (D-M5-6, CLAUDE.md).
 */
const TOOLS: { id: ScreenId; name: string; sub: string; photo: PhotoKey; badge?: { label: string; fill: "lime" | "pink" } }[] = [
  { id: "CL-01", name: "Clipping Studio", sub: "Long video in, shorts out", photo: "s2" },
  { id: "GE-01", name: "Generate", sub: "New video from a prompt", photo: "s3", badge: { label: "New", fill: "lime" } },
  { id: "TF-01", name: "Transform", sub: "Swap a face, object or scene", photo: "s4", badge: { label: "New", fill: "lime" } },
  { id: "VL-01", name: "Voice Lab", sub: "Clone or change a voice", photo: "s5", badge: { label: "Beta", fill: "pink" } },
  { id: "TR-01", name: "Translate", sub: "Dub into 30+ languages", photo: "s1" },
  { id: "ED-01", name: "Editor", sub: "Multi-track edits with Nelio AI", photo: "s6" },
];

export function ToolStrip({ title, href, allHref }: { title: "Create something" | "Or start with a tool"; href: (id: ScreenId) => string; allHref: string }) {
  return (
    <section className="flex flex-col gap-3.5" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="m-0 font-display text-[22px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text">{title}</h2>
        <span className="grow" />
        <Link href={allHref} className="tap-target text-[13.5px] font-bold text-accent-text no-underline hover:text-text">All tools →</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 md:gap-4 md:[grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]">
        {TOOLS.map((t) => {
          const live = isBuilt(screen(t.id));
          const body = (
            <>
              <div className="relative aspect-[16/10] overflow-hidden rounded-[18px] bg-surface-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- design photo, fixed crop */}
                <img src={photoSrc(t.photo)} alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 size-full object-cover object-center" />
                <div className="absolute left-3 top-3 z-[2]">
                  {live ? (t.badge ? <Sticker fill={t.badge.fill} rotate={-4} size={12}>{t.badge.label}</Sticker> : null) : <SoftChip>Coming later</SoftChip>}
                </div>
              </div>
              <div className="flex flex-col gap-[3px] px-1 pb-0.5 pt-1">
                <span className="font-display text-base font-extrabold text-text">{t.name}</span>
                <span className="text-[13px] leading-[1.4] text-muted">{t.sub}</span>
              </div>
            </>
          );
          const card = "flex min-w-0 flex-col gap-2.5 rounded-[24px] border border-border bg-surface-1 p-2 no-underline";
          return live ? (
            <Link key={t.id} href={href(t.id)} data-enter-item="" className={cn(card, "hover:border-accent")}>{body}</Link>
          ) : (
            <div key={t.id} data-enter-item="" aria-disabled="true" className={card}>{body}</div>
          );
        })}
      </div>
    </section>
  );
}
