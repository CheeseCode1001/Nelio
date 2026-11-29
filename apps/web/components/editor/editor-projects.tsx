import { ButtonLink, Chip, EmptyState, Ghost, Motion, PageHead, ShortFrame, cn } from "@nelio/ui";
import Link from "next/link";
import { StorageBanner } from "@/components/system/storage-banner";
import { EDITOR_FILTERS, EDITOR_FILTER_LABEL, type EditorData, type EditorFilter } from "@/lib/editor";
import { NewProjectButton } from "./new-project-button";
import { EDITOR_SAMPLE } from "./sample";

export interface EditorHrefs { base: string; filter: (f: EditorFilter) => string; templates: string; storage?: string }

function Header({ slug, hrefs }: { slug?: string; hrefs: EditorHrefs }) {
  return (
    <PageHead
      eyebrow="Create"
      title="Editor"
      sub="Edit any clip, recording or generated shot."
      actions={
        <>
          <ButtonLink href={hrefs.templates} variant="secondary" icon="grid">Templates</ButtonLink>
          <NewProjectButton slug={slug} base={hrefs.base} />
        </>
      }
    />
  );
}

const FILTER_EMPTY: Record<Exclude<EditorFilter, "all">, { title: string; text: string }> = {
  drafts: { title: "No drafts", text: "Projects you haven’t exported yet appear here." },
  exported: { title: "Nothing exported yet", text: "Export a project and it appears here." },
  shared: { title: "Nothing shared with you yet", text: "Projects teammates share with you appear here. Sharing arrives with team approvals." },
};

/**
 * ED-01 Editor projects: Filled, Empty, Storage full, filtered views and Loading (Studio canvas).
 * The Empty copy leaves out "record with Transform" until Transform is built (Milestone 10, D-4S-5).
 */
export function EditorProjects({ slug, d, filter, hrefs }: { slug?: string; d: EditorData; filter: EditorFilter; hrefs: EditorHrefs }) {
  if (!d.any) {
    return (
      <Motion className="flex flex-col gap-5">
        <div data-enter="" className="flex flex-col gap-5">
          <Header slug={slug} hrefs={hrefs} />
          <EmptyState
            illustration="media"
            // eslint-disable-next-line @next/next/no-img-element -- design illustration, fixed size
            art={<img src="/studio/editor-empty.webp" alt="" aria-hidden="true" width={187} height={187} className="block size-[187px] flex-none object-contain" />}
            title="Start your first edit"
            text="Open a clip from Clipping Studio or start from a template. Nelio AI handles the tedious cuts."
            actions={<><NewProjectButton slug={slug} base={hrefs.base} variant="cta" size="lg" arrow icon={null} /><ButtonLink href={hrefs.templates} variant="secondary">Browse templates</ButtonLink></>}
          />
        </div>
      </Motion>
    );
  }
  return (
    <Motion className="flex flex-col gap-5">
      <div data-enter="" className="flex flex-col gap-5">
        <Header slug={slug} hrefs={hrefs} />
        <StorageBanner storage={d.storage} near="Delete old projects or upgrade for more space." full="New exports are paused. Delete old projects or upgrade for more space." manageHref={hrefs.storage} />
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Filter projects" className="tab-scroll w-fit gap-0.5 self-start rounded-full border border-border bg-surface-1 p-1">
            {EDITOR_FILTERS.map((f) => (
              <Link key={f} href={hrefs.filter(f)} scroll={false} aria-current={f === filter ? "page" : undefined} className={cn("tap-target inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-4 py-[9px] text-sm font-bold no-underline", f === filter ? "bg-ink text-on-ink hover:text-on-ink" : "text-muted hover:text-text")}>
                {EDITOR_FILTER_LABEL[f]}
              </Link>
            ))}
          </nav>
          <span className="grow" />
          <span className="text-[12.5px] font-medium text-muted">Storage: {d.storage.label}</span>
        </div>
      </div>
      <div data-enter="">
        {d.items.length ? (
          <div className="grid grid-cols-2 gap-2.5 md:gap-3.5 md:[grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
            {d.items.map((p) => (
              <Link key={p.id} href={p.href} aria-label={p.title} className="block min-w-0 text-white no-underline hover:text-white">
                <ShortFrame
                  aspect="4/5"
                  label={p.overlay ? `Short video: ${p.overlay}` : undefined}
                  media={
                    p.poster ? (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
                      <img src={p.poster} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover" loading="lazy" />
                    ) : null
                  }
                  hook={p.overlay}
                  chips={<Chip tone={p.status.tone}>{p.status.label}</Chip>}
                  title={p.title}
                  meta={p.sub}
                />
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-card border border-border bg-surface-1 px-6 py-12 text-center shadow-card">
            <h2 className="m-0 font-display text-[20px] font-extrabold text-text">{filter === "all" ? "No projects" : FILTER_EMPTY[filter].title}</h2>
            <p className="m-0 text-sm text-muted">{filter === "all" ? "Start a new project to edit." : FILTER_EMPTY[filter].text}</p>
          </div>
        )}
      </div>
    </Motion>
  );
}

/** ED-01 Loading: the projects list itself, ghosted. */
export function EditorProjectsLoading() {
  return <Ghost><EditorProjects d={EDITOR_SAMPLE} filter="all" hrefs={{ base: "#", filter: () => "#", templates: "#" }} /></Ghost>;
}
