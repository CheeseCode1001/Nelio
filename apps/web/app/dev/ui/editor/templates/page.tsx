import { photoSrc } from "@nelio/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SAMPLE_EXTRAS } from "@/components/command-center/sample";
import { TemplatesLoading, TemplatesPage } from "@/components/editor/templates-page";
import { AppShell } from "@/components/shell/app-shell";
import type { ShellWorkspace } from "@/components/shell/types";
import { devUiEnabled } from "@/lib/dev-ui";

export const metadata: Metadata = { title: "ED-04 preview", robots: { index: false } };
const WS: ShellWorkspace = { workspaceId: "ws_ada", slug: "ada-studio", name: "Ada Studio", kind: "primary", accountType: "creator", orgSlug: "ada-studio", orgName: "Ada Studio" };
const VIDEOS = [
  { id: "a", title: "budget_myths", durationMs: 46_000, posterUrl: photoSrc("p1") },
  { id: "b", title: "jollof_on_a_budget", durationMs: 58_000, posterUrl: photoSrc("p3") },
];

/** Development-only preview of ED-04: ?state=filled|applying|loading|novideos. */
export default async function TemplatesPreview({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!devUiEnabled()) notFound();
  const state = (await searchParams).state ?? "filled";
  return (
    <AppShell current={WS} workspaces={[WS]} account={{ fullName: "Ada Okafor", email: "ada@adastudio.ng", surfaces: ["operator"] }} role="CR" extras={SAMPLE_EXTRAS} showUnbuilt active="ED-01" preview>
      {state === "loading" ? <TemplatesLoading /> : <TemplatesPage key={state} base="/dev/ui/editor" videos={state === "novideos" ? [] : VIDEOS} applying={state === "applying" ? "talking_head" : undefined} />}
    </AppShell>
  );
}
