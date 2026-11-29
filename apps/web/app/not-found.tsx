import { ButtonLink, Icon, Logo, Mark, Motion, Sticker } from "@nelio/ui";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

/** Hills behind the "404" (board: flat circles in the surface colour). */
const HILLS: [left: string, bottom: number, size: number][] = [["-6%", -110, 260], ["8%", -140, 300], ["24%", -120, 240], ["60%", -130, 280], ["76%", -110, 300], ["90%", -140, 240], ["40%", -170, 260]];

/**
 * SY-03 / M-09 Page not found (canvas refresh of 29 Nov 2026): a big "404" with the mascot in front, the
 * "Error 404" sticker, then "Oops, I think we’re lost". The public and signed-in boards are the same.
 */
export default function NotFound() {
  return (
    <Motion className="flex min-h-dvh grow flex-col bg-bg">
      <header className="flex items-center gap-3 px-4 py-3 md:px-8 md:py-5">
        <Link href="/" aria-label="Nelio home" className="tap-target no-underline">
          <Logo size={22} className="md:hidden" />
          <Logo size={24} className="hidden md:inline-flex" />
        </Link>
        <span className="grow" />
        <ButtonLink href="/login" variant="secondary" size="sm">Log in</ButtonLink>
      </header>
      <main id="main" className="flex grow flex-col justify-end">
        <div aria-hidden="true" className="relative flex h-[230px] w-full items-end justify-center overflow-hidden md:h-[470px]">
          <div className="absolute inset-0 [--hill-scale:0.45] md:[--hill-scale:1]">
            {HILLS.map(([left, bottom, size]) => (
              <span key={left} className="absolute rounded-full bg-surface-1" style={{ left, bottom: `calc(${bottom}px * var(--hill-scale, 1))`, width: `calc(${size}px * var(--hill-scale, 1))`, height: `calc(${size}px * var(--hill-scale, 1))` }} />
            ))}
          </div>
          <div className="relative flex items-end gap-1.5 font-display text-[180px] font-extrabold leading-[0.78] tracking-[-0.06em] text-surface-3 md:gap-3.5 md:text-[470px]">
            <span>4</span><span className="opacity-55">0</span><span>4</span>
          </div>
          <div className="absolute bottom-2.5 left-1/2 flex -translate-x-1/2 flex-col items-center" data-enter="">
            <Mark size={300} animated className="hidden text-text md:block" />
            <Mark size={120} animated className="text-text md:hidden" />
            <span className="-mt-1.5 h-3 w-[90px] rounded-full bg-black/45 md:h-5 md:w-[220px]" />
          </div>
          <div className="absolute left-1/2 top-4 translate-x-[50px] md:top-6 md:translate-x-[120px]">
            <Sticker fill="yellow" rotate={6} size={14}>Error 404</Sticker>
          </div>
        </div>
        <div className="flex grow flex-col items-center gap-3 bg-surface-1 px-6 pb-14 pt-7 text-center" data-enter="">
          <h1 className="m-0 font-display text-[41px] font-extrabold leading-[1.02] tracking-[-0.045em] text-text md:text-[58px]">Oops, I think we’re lost</h1>
          <p className="m-0 text-[15px] leading-[1.5] text-muted md:text-[17px]">That page moved or never existed. Your agents are fine.</p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2.5">
            <Link href="/" className="tap-target inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface-1 px-5 py-3 text-[15px] font-bold text-text no-underline hover:text-text">
              <Icon name="arrowr" size={16} className="rotate-180" />Back to home
            </Link>
            <ButtonLink href="/auth/continue" variant="ghost">Go to Command Center</ButtonLink>
          </div>
        </div>
      </main>
    </Motion>
  );
}
