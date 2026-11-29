import { studioToolEnabled } from "@nelio/config";
import type { Metadata } from "next";
import { NotBuiltYet } from "@/components/system/not-built";
import { TranslateHome } from "@/components/translate/translate-home";
import { requireWorkspace } from "@/lib/auth";
import { hrefForWorkspace } from "@/lib/hrefs";
import { loadTranslateHome } from "@/lib/translate";

export const metadata: Metadata = { title: "Translate" };

/** TR-01 Translate home. Behind the `translate` Studio tool flag (D-4S-2). */
export default async function TranslateRoute({ params }: { params: Promise<{ ws: string }> }) {
  const { workspace } = await requireWorkspace((await params).ws);
  if (!studioToolEnabled("translate")) return <NotBuiltYet title="Translate" screen="TR-01 Translate" milestone={5.1} />;
  const d = await loadTranslateHome(workspace.workspaceId);
  return <TranslateHome jobs={d.jobs} languagesReady={d.languagesReady} base={hrefForWorkspace(workspace)("TR-01")} />;
}
