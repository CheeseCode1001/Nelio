import type { Metadata } from "next";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";

export const metadata: Metadata = { title: "Templates", robots: { index: false } };

/** ED-04 Templates. Development stand-in (decision T-5) until Milestone 4S slice 4 builds it. */
export default async function EditorTemplatesRoute({ params }: { params: Promise<{ ws: string }> }) {
  await requireWorkspace((await params).ws);
  return <NotBuiltYet title="Templates" screen="ED-04 Templates" milestone={5.1} />;
}
