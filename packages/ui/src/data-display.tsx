import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { Icon, cn, type IconName, type Tone } from "./primitives";

const TONE_PAIR: Record<Tone, string> = {
  blue: "bg-accent-tint text-accent-text",
  lime: "bg-lime-tint text-lime-text",
  ai: "bg-ai-tint text-ai-text",
  ok: "bg-ok-tint text-ok-text",
  warn: "bg-warn-tint text-warn-text",
  err: "bg-err-tint text-err-text",
  neutral: "bg-surface-2 text-muted",
  ink: "bg-ink text-on-ink",
};

/** Rounded-square icon tile used at the start of list rows (generator `bubble`). */
export function Bubble({ icon, tone = "blue", size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex flex-none items-center justify-center rounded-[14px]", TONE_PAIR[tone])} style={{ width: size, height: size }}>
      <Icon name={icon} size={Math.floor(size * 0.5)} />
    </span>
  );
}

const PLATFORMS = {
  yt: { name: "YouTube", bg: "#FF0033" },
  ig: { name: "Instagram", bg: "#E1306C" },
  tt: { name: "TikTok", bg: "#0B0B14" },
  fb: { name: "Facebook", bg: "#1877F2" },
} as const;
export type Platform = keyof typeof PLATFORMS;

export function PlatformBadge({ platform, size = 32 }: { platform: Platform; size?: number }) {
  const p = PLATFORMS[platform];
  return (
    <span role="img" aria-label={p.name} className="inline-flex flex-none items-center justify-center text-white" style={{ width: size, height: size, borderRadius: Math.floor(size * 0.3), background: p.bg }}>
      <Icon name={platform} size={Math.floor(size * 0.56)} />
    </span>
  );
}

/** Stat tile (generator `stat`). `filled` uses a flat fun fill with ink text. */
export function StatTile({ label, value, sub, icon, filled }: { label: string; value: string; sub?: string; icon?: IconName; filled?: "lime" | "yellow" }) {
  const onFill = Boolean(filled);
  return (
    <section className={cn("flex min-w-0 flex-col gap-1 rounded-card px-5 py-[18px]", filled === "yellow" ? "bg-yellow text-outline" : onFill ? "bg-lime text-outline" : "border border-border bg-surface-1 shadow-card")}>
      <div className={cn("flex items-center gap-2 text-[13px] font-bold", onFill ? "text-outline" : "text-muted")}>
        {icon ? <Icon name={icon} size={16} /> : null}
        {label}
      </div>
      <div data-count="" className={cn("font-display text-[28px] font-extrabold tracking-[-0.03em] md:text-[36px]", onFill ? "text-outline" : "text-text")}>{value}</div>
      {sub ? <div className={cn("text-[13px] font-semibold", onFill ? "text-outline" : "text-muted")}>{sub}</div> : null}
    </section>
  );
}

const METER_FILL = { acc: "bg-accent", lime: "bg-lime", warn: "bg-warn", err: "bg-err", ok: "bg-ok", ai: "bg-ai" } as const;

/** Progress meter (generator `meter`). Always labelled for assistive tech. */
export function Meter({ label, right, pct, tone = "acc", ariaLabel }: { label?: string; right?: string; pct: number; tone?: keyof typeof METER_FILL; ariaLabel?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {label || right ? (
        <div className="flex justify-between gap-2 text-[13px]">
          <span className="font-semibold text-text">{label}</span>
          <span className="font-semibold text-muted">{right}</span>
        </div>
      ) : null}
      <div role="progressbar" aria-label={ariaLabel || label || right || "Progress"} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-surface-3">
        <div data-meter="" className={cn("h-full origin-left rounded-full", METER_FILL[tone])} style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

/** Row of counted stages (generator `pipeline`). */
export function Pipeline({ items }: { items: { label: string; value: number; tone: Tone }[] }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {items.map((it) => (
        <div key={it.label} className={cn("flex flex-[1_1_120px] flex-col gap-0.5 rounded-row p-4", TONE_PAIR[it.tone].split(" ")[0])}>
          <span className={cn("text-xs font-extrabold uppercase tracking-[0.05em]", TONE_PAIR[it.tone].split(" ")[1])}>{it.label}</span>
          <span className="font-display text-[30px] font-extrabold text-text">{it.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Coloured strip directly under the top bar (generator `topstrip`). One action at most. */
export function TopStrip({ tone, icon, text, action }: { tone: Tone; icon: IconName; text: string; action?: ReactNode }) {
  const [bg, fg] = TONE_PAIR[tone].split(" ");
  return (
    <div role={tone === "err" ? "alert" : "status"} className={cn("flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-text md:px-5", bg)}>
      <span className={cn("inline-flex", fg)}><Icon name={icon} size={18} /></span>
      <span className="min-w-0">{text}</span>
      {action ? <span className={cn("ml-auto flex-none font-extrabold [&_a]:font-extrabold [&_a]:text-[inherit] [&_a]:underline", fg)}>{action}</span> : null}
    </div>
  );
}

export function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <h2 className="m-0 font-display text-[21px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[22px]">{title}</h2>
      <span className="grow" />
      {right}
    </div>
  );
}

export function CardHead({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="m-0 font-display text-[17px] font-bold leading-tight text-text">{title}</h3>
        {sub ? <p className="m-0 text-[13px] leading-[1.55] text-muted">{sub}</p> : null}
      </div>
      <span className="grow" />
      {right}
    </div>
  );
}

// ------------------------------------------------------------------ Skeletons (opacity pulse, no shimmer)
export function Sk({ w = "100%", h = 14, r = 8, className }: { w?: string | number; h?: number; r?: number; className?: string }) {
  return <span aria-hidden="true" className={cn("block animate-n-pulse bg-surface-3", className)} style={{ width: w, height: h, borderRadius: r }} />;
}

export function SkLines({ n = 3 }: { n?: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      {["72%", "94%", "58%", "86%", "40%"].slice(0, n).map((w) => <Sk key={w} w={w} h={12} r={6} />)}
    </div>
  );
}

export function SkCard({ lines = 2 }: { lines?: number }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-card border border-border bg-surface-1 p-3.5 shadow-card md:p-[18px]">
      <div className="flex items-center gap-3">
        <Sk w={44} h={44} r={14} />
        <div className="flex flex-1 flex-col gap-2">
          <Sk w="60%" />
          <Sk w="35%" h={10} />
        </div>
      </div>
      <SkLines n={lines} />
    </section>
  );
}

export function SkStat() {
  return (
    <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface-1 p-3.5 shadow-card md:p-[18px]">
      <Sk w="40%" h={12} />
      <Sk w="55%" h={30} r={10} />
      <Sk w="30%" h={10} />
    </section>
  );
}

export function SkRows({ n = 5 }: { n?: number }) {
  return (
    <div className="overflow-hidden rounded-row border border-border bg-surface-1">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0">
          <Sk w={36} h={36} r={12} />
          <div className="flex flex-1 flex-col gap-2">
            <Sk w="50%" h={12} r={6} />
            <Sk w="30%" h={10} r={6} />
          </div>
          <Sk w={80} h={24} r={999} />
        </div>
      ))}
    </div>
  );
}

export function LoadingNote({ text = "Loading…" }: { text?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-[12.5px] font-bold text-accent-text">
      <span data-spin="" className="inline-flex"><Icon name="refresh" size={16} /></span>
      {text}
    </div>
  );
}

// ------------------------------------------------------------------ Row cards (Delight refresh: tables became rows)
export interface RowField {
  label: string;
  value: ReactNode;
  /** spans the full width on mobile (status with a progress bar) */
  wide?: boolean;
  /** Below 1024 px this field (a status chip) sits beside the title instead of in the grid (refresh of 20 Nov 2026). */
  headline?: boolean;
}

type RowCardProps = { primary: ReactNode; fields: RowField[]; action?: ReactNode; actionWidth?: number; dim?: boolean; className?: string };

/**
 * A list of row cards. Desktop (1024 px and up): every row shares one grid, so fields line up in columns across
 * rows (CSS subgrid: primary at least 240 px, then each field and the action at their content width, spread
 * out). Below 1024 px: each row is a card with the title (and its headline chip) on top, fields two to a row,
 * then the action.
 */
/**
 * `columns`: the row shape when the children are wrappers around `RowCard` (the list can't read their fields):
 * how many fields each row has, and whether it has an action.
 */
export function RowCardList({ label, children, className, columns }: { label: string; children: ReactNode; className?: string; columns?: { fields: number; action?: boolean } }) {
  const first = Children.toArray(children).find((c): c is ReactElement<RowCardProps> => isValidElement(c) && Array.isArray((c.props as RowCardProps).fields));
  const n = columns?.fields ?? (first ? first.props.fields.length : 0);
  const action = columns ? columns.action : Boolean(first?.props.action);
  const cols = `minmax(240px,auto)${" auto".repeat(n)}${action ? " auto" : ""}`;
  return (
    <div
      role="list"
      aria-label={label}
      className={cn("flex min-w-0 flex-col gap-2.5 lg:grid lg:justify-between lg:gap-x-[clamp(16px,2.2vw,32px)] lg:gap-y-2.5 lg:overflow-x-auto lg:[grid-template-columns:var(--row-cols)]", className)}
      style={{ ["--row-cols" as string]: cols }}
    >
      {children}
    </div>
  );
}

export function RowCard({ primary, fields, action, dim, className }: RowCardProps) {
  const head = fields.find((f) => f.headline);
  return (
    <div
      role="listitem"
      data-enter-item=""
      className={cn(
        "grid min-w-0 grid-cols-2 items-center gap-x-3.5 gap-y-3 rounded-[20px] border border-border bg-surface-1 p-3.5 shadow-card",
        "lg:col-span-full lg:box-border lg:min-h-16 lg:[grid-template-columns:subgrid] lg:py-3 lg:pl-[18px] lg:pr-4",
        className,
      )}
    >
      <div className="col-span-2 flex min-w-0 items-center justify-between gap-2.5 lg:col-span-1">
        <div className={cn("min-w-0 flex-1 break-words text-[15px] font-bold text-text", dim && "text-muted")}>{primary}</div>
        {head ? <span className="flex-none lg:hidden">{head.value}</span> : null}
      </div>
      {fields.map((f) => (
        <div key={f.label} className={cn("flex min-w-0 flex-col gap-1", f.wide && "col-span-2 lg:col-span-1", f.headline && "max-lg:hidden")}>
          <span className="text-[11.5px] font-bold tracking-[0.02em] text-muted">{f.label}</span>
          <span className={cn("min-w-0 break-words text-sm font-semibold text-text", dim && "text-muted")}>{f.value}</span>
        </div>
      ))}
      {action ? <div className="col-span-2 flex min-w-0 justify-start lg:col-span-1 lg:justify-end">{action}</div> : null}
    </div>
  );
}

/** Loading rows shaped like the row cards they become (skeletons follow the real content; pulse, no shimmer). */
export function RowCardSkeleton({ rows = 4, fields = 4 }: { rows?: number; fields?: number }) {
  const widths = [68, 48, 58, 39, 52, 44];
  return (
    <div aria-hidden="true" className="flex min-w-0 flex-col gap-2.5">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex min-w-0 items-center gap-4 rounded-[20px] border border-border bg-surface-1 px-[18px] py-4">
          <span className="block h-3.5 w-[70%] animate-n-pulse rounded-md bg-surface-3 lg:w-auto lg:flex-[2.2]" style={{ animationDelay: `${r * 0.07}s` }} />
          {Array.from({ length: fields }, (_, f) => (
            <span key={f} className="hidden min-w-0 flex-1 flex-col gap-1.5 lg:flex">
              <span className="block h-2 w-12 animate-n-pulse rounded bg-surface-3" style={{ animationDelay: `${r * 0.07}s` }} />
              <span className="block h-3 animate-n-pulse rounded-md bg-surface-3" style={{ width: widths[(r + f) % widths.length], animationDelay: `${r * 0.07}s` }} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Loading state that keeps the real layout (refresh of 20 Nov 2026, the boards' "skz" skeletons): the page is drawn
 * with placeholder content, its text becomes soft grey blocks, pictures and icons go flat grey, and nothing inside
 * can be focused or clicked. Screen readers hear only "Loading…".
 */
export function Ghost({ children, label = "Loading…", className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={cn("relative", className)} aria-busy="true">
      <span role="status" className="sr-only">{label}</span>
      <div className="n-ghost" aria-hidden="true" inert>{children}</div>
    </div>
  );
}
