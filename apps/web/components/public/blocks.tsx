import { cn } from "@nelio/ui";
import type { CSSProperties, ReactNode } from "react";

/**
 * Display type with the generator's mobile scaling (handoff §6.2):
 *   big (hero, page titles): 20 + (size - 20) × 0.42 below 768 px
 *   heading (section titles): 20 + (size - 20) × 0.55
 */
const mobileSize = (size: number, f: number) => Math.round(20 + (size - 20) * f);
// Line height is set inline: a font-size utility with a variable would otherwise reset it to the page default.
const sizeVars = (size: number, f: number) => ({ "--fs-m": `${mobileSize(size, f)}px`, "--fs-d": `${size}px` }) as CSSProperties;

export function Big({ size, mobile, as: Tag = "h1", className, style, children }: { size: number; mobile?: number; as?: "h1" | "h2" | "p"; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <Tag className={cn("m-0 font-display font-extrabold leading-[1.02] tracking-[-0.045em] text-text text-[length:var(--fs-m)] md:text-[length:var(--fs-d)]", className)} style={{ lineHeight: 1.02, ...sizeVars(size, 0.42), ...(mobile ? ({ "--fs-m": `${mobile}px` } as CSSProperties) : {}), ...style }}>
      {children}
    </Tag>
  );
}

export function SectionHeading({ size, as: Tag = "h2", className, children }: { size: number; as?: "h2" | "h3"; className?: string; children: ReactNode }) {
  return (
    <Tag className={cn("m-0 font-display font-extrabold leading-[1.08] tracking-[-0.03em] text-text text-[length:var(--fs-m)] md:text-[length:var(--fs-d)]", className)} style={{ lineHeight: 1.08, ...sizeVars(size, 0.55) }}>
      {children}
    </Tag>
  );
}

/** Lime highlight behind words in a title (generator `hl`). */
export function Highlight({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-[18px] bg-lime px-3.5 leading-[1.1] text-outline">{children}</span>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <span className="inline-flex w-fit max-w-full items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.08em] text-accent-text">{children}</span>;
}

/**
 * Marketing section: 72 × 48 px padding on desktop, 40 × 16 on mobile, 1200 px content (handoff §6.3).
 * The generator's `section` always uses these values, so pages pass no padding of their own.
 */
export function Section({ children, tone, center, className, inner, pad }: { children: ReactNode; tone?: "s2"; center?: boolean; className?: string; inner?: string; pad?: string }) {
  return (
    <section className={cn("relative overflow-hidden px-4 py-10 md:px-12 md:py-[72px]", tone === "s2" && "bg-surface-2", pad, className)}>
      <div className={cn("relative mx-auto flex max-w-[1200px] flex-col gap-7", center && "items-center text-center", inner)}>{children}</div>
    </section>
  );
}

export function SectionHead({ eyebrow, title, sub, center = true }: { eyebrow: string; title: string; sub?: string; center?: boolean }) {
  return (
    <div data-reveal="" className={cn("flex flex-col gap-3", center && "items-center text-center")}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <SectionHeading size={48}>{title}</SectionHeading>
      {sub ? <p className="m-0 text-[17px] leading-[1.55] text-muted">{sub}</p> : null}
    </div>
  );
}

/** Flat card with the hard ink shadow (generator "sticker card"). */
export function StickerCard({ fill, children, className, shadow = 6 }: { fill: string; children: ReactNode; className?: string; shadow?: 5 | 6 }) {
  return (
    <div className={cn("flex flex-col gap-2.5 rounded-panel border-2 border-outline p-6 text-outline", shadow === 6 ? "shadow-sticker-card" : "shadow-[5px_5px_0_var(--n-ol)]", className)} style={{ background: fill }}>
      {children}
    </div>
  );
}

/**
 * Split hero (canvas refresh of 29 Nov 2026): a framed panel with the title on ink and a photo beside it. The
 * ink panel stays dark in both themes, so its type is fixed white. Side by side from 1024 px; stacked below.
 */
export function SplitHero({ children, photo, label, position = "center", minH, corner }: { children: ReactNode; photo: string; label: string; position?: string; minH: number; corner?: ReactNode }) {
  return (
    <section className="px-3 py-3 md:px-6 md:pb-2 md:pt-5">
      <div className="flex flex-col gap-2.5 rounded-[30px] border border-border bg-surface-1 p-2.5 md:rounded-[38px] md:p-3.5 lg:flex-row lg:gap-3.5">
        <div className="relative box-border flex min-w-0 flex-col justify-end gap-4 overflow-hidden rounded-[24px] bg-[#0B0B14] px-5 py-[26px] md:gap-5 md:rounded-[30px] md:px-10 md:py-11 lg:min-h-[var(--hero-h)] lg:flex-[0_0_46%] lg:px-8 xl:flex-[0_0_41%] xl:px-10" style={{ "--hero-h": `${minH}px` } as CSSProperties}>
          <svg aria-hidden="true" viewBox="0 0 260 110" fill="none" className="pointer-events-none absolute -right-[110px] -top-[26px] h-[92px] w-[220px] md:-right-10 md:-top-2 md:h-[126px] md:w-[300px]">
            <path d="M-10 92 C 40 98, 70 70, 62 44 C 55 20, 22 24, 26 48 C 30 72, 78 80, 130 64 C 180 48, 220 26, 275 6" stroke="#B6F24A" strokeWidth="6" strokeLinecap="round" />
          </svg>
          <div data-enter="" className="relative flex flex-col items-start gap-3.5 text-left text-white md:gap-[18px]">{children}</div>
        </div>
        <div role="img" aria-label={label} className="relative min-h-[300px] min-w-0 flex-auto overflow-hidden rounded-[24px] bg-surface-3 md:rounded-[30px] lg:min-h-[var(--hero-h)]" style={{ "--hero-h": `${minH}px` } as CSSProperties}>
          {/* eslint-disable-next-line @next/next/no-img-element -- design photo, full-bleed crop */}
          <img src={photo} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover" style={{ objectPosition: position }} />
          {corner}
        </div>
      </div>
    </section>
  );
}

/** Note card in a hero photo's corner: an avatar, two lines and a sticker (board "Clip scored 82"). */
export function PhotoNote({ avatar, title, sub, children }: { avatar: string; title: string; sub: string; children: ReactNode }) {
  return (
    <div className="absolute bottom-4 left-4 z-[2] max-w-[calc(100%-32px)]">
      <div className="flex items-center gap-2.5 rounded-[18px] border border-border bg-surface-1 py-2.5 pl-2.5 pr-3.5 shadow-[0_10px_30px_rgba(0,0,0,.35)]">
        <span className="relative inline-block size-9 flex-none overflow-hidden rounded-full border-[3px] border-outline bg-yellow">
          {/* eslint-disable-next-line @next/next/no-img-element -- avatar crop */}
          <img src={avatar} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover object-top" />
        </span>
        <div className="flex min-w-0 flex-col gap-px">
          <span className="text-[13.5px] font-extrabold text-text">{title}</span>
          <span className="text-xs text-muted">{sub}</span>
        </div>
        <span className="ml-1.5 flex-none">{children}</span>
      </div>
    </div>
  );
}
