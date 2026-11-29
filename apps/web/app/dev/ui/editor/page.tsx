import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SAMPLE_EXTRAS } from "@/components/command-center/sample";
import { EditorProjects, EditorProjectsLoading } from "@/components/editor/editor-projects";
import { EDITOR_SAMPLE as SAMPLE } from "@/components/editor/sample";
import { AppShell } from "@/components/shell/app-shell";
import type { ShellWorkspace } from "@/components/shell/types";
import { devUiEnabled } from "@/lib/dev-ui";
import { EDITOR_FILTERS, type EditorFilter } from "@/lib/editor";

export const metadata: Metadata = { title: "ED-01 preview", robots: { index: false } };
const WS: ShellWorkspace = { workspaceId: "ws_ada", slug: "ada-studio", name: "Ada Studio", kind: "primary", accountType: "creator", orgSlug: "ada-studio", orgName: "Ada Studio" };

/** Development-only preview of ED-01: ?state=filled|empty|loading|storage|storage-near and ?filter=drafts|exported|shared. */
export default async function EditorPreview({ searchParams }: { searchParams: Promise<{ state?: string; filter?: string }> }) {
  if (!devUiEnabled()) notFound();
  const sp = await searchParams;
  const state = sp.state ?? "filled";
  const filter: EditorFilter = (EDITOR_FILTERS as readonly string[]).includes(sp.filter ?? "") ? (sp.filter as EditorFilter) : "all";
  const items = filter === "drafts" ? SAMPLE.items.filter((i) => i.status.label === "Draft") : filter === "exported" ? SAMPLE.items.filter((i) => i.status.label === "Exported") : filter === "shared" ? [] : SAMPLE.items;
  const d =
    state === "empty" ? { ...SAMPLE, items: [], any: false }
    : state === "storage" ? { ...SAMPLE, items, storage: { label: "100 of 100 GB", level: "full" as const } }
    : state === "storage-near" ? { ...SAMPLE, items, storage: { label: "94 of 100 GB", level: "near" as const } }
    : { ...SAMPLE, items };
  const hrefs = { base: "#ED-02", filter: (f: EditorFilter) => (f === "all" ? "/dev/ui/editor" : `/dev/ui/editor?filter=${f}`), templates: "#ED-04", storage: "#BI-01" };
  return (
    <AppShell current={WS} workspaces={[WS]} account={{ fullName: "Ada Okafor", email: "ada@adastudio.ng", surfaces: ["operator"] }} role="CR" extras={SAMPLE_EXTRAS} showUnbuilt active="ED-01" preview>
      {state === "loading" ? <EditorProjectsLoading /> : <EditorProjects d={d} filter={filter} hrefs={hrefs} />}
    </AppShell>
  );
}
