"use client";

import { EDITOR_TEMPLATES, TEMPLATE_CATEGORIES, editorClock, type EditorTemplate, type TemplateCategory } from "@nelio/domain";
import { Button, Chip, Ghost, Icon, Motion, ResponsiveDialog, ShortFrame, cn, photoSrc } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createEditorProjectAction } from "@/lib/actions/editor";

export interface TemplateVideo { id: string; title: string; durationMs: number; posterUrl: string | null }

/**
 * ED-04 Templates: saved layouts (format, caption style, titles and lower third) in your brand kit's colour
 * (D-4S-8). Picking one asks which video to place in it, then opens the new project.
 */
export function TemplatesPage({ slug, base, videos, applying: applyingPreview }: { slug?: string; base: string; videos: TemplateVideo[]; applying?: string }) {
  const router = useRouter();
  const [cat, setCat] = useState<TemplateCategory | "all">("all");
  const [picked, setPicked] = useState<EditorTemplate | null>(null);
  const [applying, setApplying] = useState<EditorTemplate | null>(applyingPreview ? EDITOR_TEMPLATES.find((x) => x.key === applyingPreview) ?? null : null);
  const [error, setError] = useState<string | null>(null);
  const shown = cat === "all" ? EDITOR_TEMPLATES : EDITOR_TEMPLATES.filter((x) => x.category === cat);

  const apply = async (tpl: EditorTemplate, assetId: string | null) => {
    setPicked(null);
    setApplying(tpl);
    setError(null);
    if (!slug) return;
    const r = await createEditorProjectAction(slug, { kind: "template", template: tpl.key, assetId });
    if (!r.ok) {
      setApplying(null);
      return setError(r.error);
    }
    router.push(`${base}/${r.projectId}`);
  };

  return (
    <Motion className="flex flex-col gap-5">
      <div data-enter="" className="flex flex-col gap-5">
        <header className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2 text-[13px] font-semibold text-muted">
            <a href={base} className="tap-target text-muted no-underline hover:text-text">Editor</a> › Templates
          </nav>
          <h1 className="m-0 font-display text-[29px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text md:text-[36px]">Templates</h1>
          <p className="m-0 mt-1.5 text-[15px] leading-[1.55] text-muted">Start from a proven format. Your brand kit is applied for you.</p>
        </header>
        <div role="tablist" aria-label="Template types" className="tab-scroll w-fit max-w-full gap-0.5 self-start rounded-full border border-border bg-surface-1 p-1">
          {(["all", ...Object.keys(TEMPLATE_CATEGORIES)] as (TemplateCategory | "all")[]).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={c === cat} onClick={() => setCat(c)} className={cn("inline-flex min-h-10 flex-none cursor-pointer items-center whitespace-nowrap rounded-full border-0 px-4 py-[9px] text-sm font-bold", c === cat ? "bg-ink text-on-ink" : "bg-transparent text-muted")}>
              {c === "all" ? "All" : TEMPLATE_CATEGORIES[c]}
            </button>
          ))}
        </div>
        {error ? <p role="alert" className="m-0 text-sm font-semibold text-err-text">{error}</p> : null}
      </div>
      <div data-enter="" className="grid grid-cols-2 gap-2.5 md:gap-3.5 md:[grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
        {shown.map((tpl) => (
          <button key={tpl.key} type="button" aria-label={tpl.title} onClick={() => setPicked(tpl)} className="block min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left text-white">
            <ShortFrame
              aspect="4/5"
              label={`Short video: ${tpl.overlay}`}
              // eslint-disable-next-line @next/next/no-img-element -- design photo, fixed set
              media={<img src={photoSrc(tpl.photo)} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover object-top" loading="lazy" />}
              hook={tpl.overlay}
              chips={<span className="inline-flex w-fit items-center gap-[5px] whitespace-nowrap rounded-full bg-surface-2 px-2.5 py-1 text-[12.5px] font-bold text-muted"><Icon name="palette" size={13} />Uses your brand kit</span>}
              title={tpl.title}
              meta={tpl.sub}
            />
          </button>
        ))}
      </div>

      <ResponsiveDialog open={Boolean(picked)} onOpenChange={(v) => { if (!v) setPicked(null); }} title={picked ? `Use “${picked.title}”` : "Use template"} maxWidth={520}>
        <p className="m-0 text-sm text-muted">Pick the video to place in it. You can change everything afterwards.</p>
        {videos.length ? (
          <ul className="m-0 flex max-h-[360px] list-none flex-col gap-2 overflow-y-auto p-0">
            {videos.map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => picked && void apply(picked, v.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-row border border-border bg-surface-1 p-2.5 text-left text-text">
                  <span className="relative block h-12 w-[72px] flex-none overflow-hidden rounded-xl bg-violet">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
                    {v.posterUrl ? <img src={v.posterUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                  </span>
                  <span className="flex min-w-0 grow flex-col">
                    <span className="truncate text-sm font-bold">{v.title}</span>
                    <span className="text-[12.5px] text-muted">{editorClock(v.durationMs)}</span>
                  </span>
                  <Icon name="chev" size={16} className="text-muted" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 rounded-row border border-border p-3 text-sm text-muted">No processed videos yet. Upload one in the Clipping Studio, or start the layout without a video.</p>
        )}
        <div className="flex flex-wrap justify-between gap-2.5">
          <Button variant="ghost" onClick={() => setPicked(null)}>Cancel</Button>
          <Button variant="secondary" onClick={() => picked && void apply(picked, null)}>Start without a video</Button>
        </div>
      </ResponsiveDialog>

      {applying ? (
        <div role="status" className="fixed inset-x-4 bottom-[88px] z-40 flex items-start gap-3 rounded-[20px] border border-border bg-surface-1 p-4 shadow-[0_12px_40px_rgba(0,0,0,0.35)] md:bottom-auto md:left-auto md:right-6 md:top-[84px] md:w-[360px]">
          <span className="inline-flex size-9 flex-none items-center justify-center rounded-[14px] bg-accent-tint text-accent-text"><Icon name="refresh" size={17} className="motion-safe:animate-spin" /></span>
          <span className="flex min-w-0 grow flex-col gap-0.5">
            <span className="text-sm font-bold text-text">Applying “{applying.title}”</span>
            <span className="text-[12.5px] text-muted">Placing your clip and brand kit</span>
          </span>
          <span className="flex-none text-xs text-muted">just now</span>
        </div>
      ) : null}
    </Motion>
  );
}

export function TemplatesLoading() {
  return <Ghost><TemplatesPage base="#" videos={[]} /></Ghost>;
}
