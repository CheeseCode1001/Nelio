"use client";

import { ButtonLink, Icon, IconButton, Logo, Mark, PlatformBadge, ResponsiveDialog, cn } from "@nelio/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const NAV = [
  { label: "Product", href: "/product" },
  { label: "Use cases", href: "/use-cases/agencies" },
  { label: "Pricing", href: "/pricing" },
  { label: "Licensing", href: "/licensing" },
  { label: "FAQ", href: "/faq" },
];

/** Public header (generator `pubnav` / `mpubnav`). Below 768 px: logo, Start free, menu button opening a bottom sheet. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const isActive = (href: string) => path === href || (href.startsWith("/use-cases") && path.startsWith("/use-cases"));
  return (
    <>
      <header className="sticky top-0 z-[5] flex items-center gap-2 border-b border-border bg-surface-1 px-4 py-3 md:static md:flex-wrap md:gap-6 md:px-12 md:py-[18px]">
        <Link href="/" aria-label="Nelio home" className="tap-target no-underline">
          <Logo size={22} className="md:hidden" />
          <Logo size={26} className="hidden md:inline-flex" />
        </Link>
        <nav aria-label="Site" className="ml-6 hidden flex-wrap gap-[26px] md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isActive(n.href) ? "page" : undefined} className="tap-target text-[15px] font-semibold text-text no-underline hover:text-accent-text aria-[current=page]:text-accent-text">
              {n.label}
            </Link>
          ))}
        </nav>
        <span className="grow" />
        <ButtonLink href="/login" variant="ghost" className="hidden md:inline-flex">Log in</ButtonLink>
        <ButtonLink href="/signup" variant="cta" arrow className="hidden md:inline-flex">Start free</ButtonLink>
        <ButtonLink href="/signup" variant="cta" size="sm" className="md:hidden">Start free</ButtonLink>
        <IconButton icon="menu" label="Open menu" onClick={() => setOpen(true)} aria-haspopup="dialog" className="md:hidden" />
      </header>
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Site menu" description="Site navigation" hideTitle sheetGap="tight">
        <div className="flex items-center gap-3">
          <Logo size={22} />
          <span className="grow" />
          <IconButton icon="x" label="Close menu" onClick={() => setOpen(false)} />
        </div>
        <nav aria-label="Site menu" className="flex flex-col gap-2">
          {[...NAV, { label: "Status", href: "/status" }].map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="flex min-h-[73px] items-center justify-between border-b border-border px-1 py-3.5 font-display text-[22px] font-extrabold text-text no-underline hover:text-text">
              {n.label}
              <Icon name="chev" size={20} />
            </Link>
          ))}
        </nav>
        <div className="mt-3 flex flex-col gap-2.5">
          <ButtonLink href="/signup" variant="cta" size="lg" arrow full>Start free</ButtonLink>
          <ButtonLink href="/login" variant="secondary" size="lg" full>Log in</ButtonLink>
        </div>
      </ResponsiveDialog>
    </>
  );
}

/** Footer pills (canvas refresh of 29 Nov 2026). `desktop`: shown from 768 px only, as the mobile board lists fewer. */
const FOOT_NAV = [
  { label: "Home", href: "/" },
  { label: "Product", href: "/product" },
  { label: "Use cases", href: "/use-cases/agencies" },
  { label: "Pricing", href: "/pricing" },
  { label: "Licensing", href: "/licensing" },
  { label: "FAQ", href: "/faq" },
  { label: "Status", href: "/status" },
];
const STUDIO = [
  { label: "Clipping Studio", href: "/product#clipping" },
  { label: "Editor", href: "/product#editor" },
  { label: "Generate", href: "/product#generate" },
  { label: "Transform", href: "/product#transform" },
  { label: "Voice Lab", href: "/product#voice-lab" },
  { label: "Translate", href: "/product#translate" },
];
const LEGAL = [
  { label: "Terms", href: "/legal/terms" },
  { label: "Privacy", href: "/legal/privacy" },
  { label: "Acceptable use", href: "/legal/acceptable-use", desktop: true },
  { label: "Takedown requests", mobileLabel: "Takedowns", href: "/legal/takedown" },
];
/** Nelio's own social accounts, shown only once their addresses are configured (no placeholder links). */
const SOCIAL = [
  { platform: "ig" as const, label: "Instagram", href: process.env.NEXT_PUBLIC_NELIO_INSTAGRAM_URL },
  { platform: "yt" as const, label: "YouTube", href: process.env.NEXT_PUBLIC_NELIO_YOUTUBE_URL },
  { platform: "tt" as const, label: "TikTok", href: process.env.NEXT_PUBLIC_NELIO_TIKTOK_URL },
].filter((s) => s.href);
const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ? `mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL}` : "/faq";

const Label = ({ children }: { children: ReactNode }) => <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[rgba(11,11,20,.62)]">{children}</span>;

function Pill({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("tap-target inline-flex w-fit items-center whitespace-nowrap rounded-full border-[1.5px] border-outline px-3 py-1 font-display text-[15px] font-bold leading-[1.3] text-outline no-underline hover:bg-outline hover:text-lime", className)}>
      {children}
    </Link>
  );
}

/**
 * Product updates (board): there's no mailing service yet, so the card says so instead of collecting addresses
 * it couldn't send to (D-4S-10).
 */
function UpdatesCard() {
  return (
    <div className="box-border flex w-full flex-col gap-2.5 rounded-[22px] bg-white p-4 text-outline md:max-w-[300px] md:p-5">
      <span className="font-display text-[22px] font-extrabold tracking-[-0.03em] md:text-[26px]">Product updates</span>
      <span className="text-[12.5px] leading-[1.45] text-[#3A3F4E]">New tools and features, about once a month. Sign-ups open soon.</span>
      <label htmlFor="nl-email" className="sr-only">Email address</label>
      <input id="nl-email" type="email" placeholder="Email address" disabled className="box-border h-11 rounded-xl border border-[#D5D9E2] bg-white px-3.5 text-sm text-outline disabled:cursor-not-allowed disabled:opacity-70" />
      <div className="flex items-center gap-2">
        <button type="button" disabled className="h-11 flex-1 cursor-not-allowed rounded-full border-0 bg-outline px-[18px] text-left text-sm font-bold text-white opacity-70">Coming soon</button>
        <span aria-hidden="true" className="box-border inline-flex size-11 items-center justify-center rounded-full border-2 border-outline bg-pink"><Icon name="arrowr" size={18} className="text-outline" /></span>
      </div>
    </div>
  );
}

/** Public footer (canvas refresh of 29 Nov 2026): a lime panel with pill links, product updates and the large wordmark. */
export function SiteFooter() {
  return (
    <footer className="bg-bg px-3 pb-3 pt-2 md:px-6 md:pb-6">
      <div className="relative flex flex-col gap-[22px] overflow-hidden rounded-[30px] bg-lime px-[18px] pb-[18px] pt-8 text-outline md:block md:rounded-[40px] md:px-12 md:pb-[26px] md:pt-[52px]">
        <svg aria-hidden="true" width="520" height="218" viewBox="0 0 260 110" fill="none" className="pointer-events-none absolute -right-[60px] top-[120px] hidden rotate-[-24deg] md:block">
          <path d="M-10 92 C 40 98, 70 70, 62 44 C 55 20, 22 24, 26 48 C 30 72, 78 80, 130 64 C 180 48, 220 26, 275 6" stroke="#2F5BFF" strokeWidth="22" strokeLinecap="round" />
        </svg>
        <div className="relative mx-auto flex max-w-[1300px] flex-col gap-[22px] md:flex-row md:gap-8">
          <div className="flex flex-col gap-7 md:flex-[1.4_1_0]">
            <span className="max-w-[440px] font-display text-[32px] font-extrabold leading-[1.04] tracking-[-0.045em] md:text-[54px] md:leading-[1.02]">Short-form that grows your brand.</span>
            <div className="hidden flex-col gap-1.5 md:flex">
              <Label>Contact</Label>
              <Link href={SUPPORT} className="font-display text-[20px] font-extrabold text-outline no-underline hover:underline">Help centre &amp; support</Link>
              <span className="text-sm text-[#1F2330]">Made in Lagos, Nigeria</span>
            </div>
          </div>
          <nav aria-label="Footer" className="flex flex-col gap-2 md:flex-[1_1_0]">
            <Label>Navigation</Label>
            <div className="flex flex-wrap gap-2 md:flex-col">{FOOT_NAV.map((l) => <Pill key={l.href} href={l.href}>{l.label}</Pill>)}</div>
          </nav>
          <div className="flex flex-col gap-2 md:flex-[1_1_0]">
            <div className="hidden flex-col gap-2 md:flex">
              <Label>Studio</Label>
              {STUDIO.map((l) => <Pill key={l.href} href={l.href}>{l.label}</Pill>)}
              <span className="h-2.5" />
            </div>
            <Label>Legal</Label>
            <div className="flex flex-wrap gap-2 md:flex-col">
              {LEGAL.map((l) => (
                <Pill key={l.href} href={l.href} className={l.desktop ? "hidden md:inline-flex" : undefined}>
                  {l.mobileLabel ? <><span className="md:hidden">{l.mobileLabel}</span><span className="hidden md:inline">{l.label}</span></> : l.label}
                </Pill>
              ))}
            </div>
          </div>
          <div className="relative z-[1] flex flex-col gap-[22px] md:flex-[1.1_1_0] md:items-end md:gap-[18px]">
            {SOCIAL.length ? (
              <div className="flex items-center gap-2.5">
                <Label>Follow us</Label>
                {SOCIAL.map((s) => (
                  <a key={s.platform} href={s.href} aria-label={`Nelio on ${s.label}`} className="inline-flex size-11 items-center justify-center rounded-full bg-outline">
                    <PlatformBadge platform={s.platform} size={22} />
                  </a>
                ))}
              </div>
            ) : null}
            <UpdatesCard />
          </div>
        </div>
        <div aria-hidden="true" className="relative mx-auto flex max-w-[1300px] items-center gap-3 overflow-hidden md:mt-10 md:gap-[18px]">
          <Mark size={80} variant="black" className="translate-y-[5px] md:hidden" />
          <Mark size={197} variant="black" className="hidden translate-y-[9px] md:block" />
          <span className="whitespace-nowrap font-display text-[78px] font-extrabold leading-[0.8] tracking-[-0.06em] text-outline md:text-[230px]">nelio</span>
        </div>
        <div className="relative mx-auto flex max-w-[1300px] flex-wrap justify-between gap-2 text-[10.5px] font-bold uppercase tracking-[0.1em] text-[rgba(11,11,20,.7)] md:mt-[18px] md:text-[11px]">
          <span className="md:hidden">© 2026 Nelio · Prices in USD, pay in NGN</span>
          <span className="hidden md:inline">© 2026 Nelio. All rights reserved.</span>
          <span className="hidden md:inline">Prices in USD · pay in NGN at checkout</span>
        </div>
      </div>
    </footer>
  );
}
