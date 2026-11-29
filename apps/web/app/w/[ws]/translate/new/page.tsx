import { studioToolEnabled } from "@nelio/config";
import type { Metadata } from "next";
import { NotBuiltYet } from "@/components/system/not-built";
import { NewTranslation } from "@/components/translate/new-translation";
import { requireWorkspace } from "@/lib/auth";
import { hrefForWorkspace } from "@/lib/hrefs";
import { loadNewTranslation } from "@/lib/translate";

export const metadata: Metadata = { title: "New translation" };

/** TR-02 New translation (subtitles). `?asset=` picks the video (from ED-02, CL-03 or "Add language"). */
export default async function NewTranslationRoute({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ asset?: string }> }) {
  const [{ ws }, sp] = await Promise.all([params, searchParams]);
  const { workspace } = await requireWorkspace(ws);
  if (!studioToolEnabled("translate")) return <NotBuiltYet title="Translate" screen="TR-02 New translation" milestone={5.1} />;
  const asset = sp.asset && /^[0-9a-f-]{36}$/i.test(sp.asset) ? sp.asset : null;
  const d = await loadNewTranslation(workspace.workspaceId, asset);
  return <NewTranslation key={d.video?.id ?? "none"} slug={workspace.slug} d={d} base={hrefForWorkspace(workspace)("TR-01")} />;
}
