import type { Metadata } from "next";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";

export const metadata: Metadata = { title: "Export", robots: { index: false } };

/** ED-03 Export. Development stand-in (decision T-5) until Milestone 4S slice 4 builds it. */
export default async function EditorExportRoute({ params }: { params: Promise<{ ws: string }> }) {
  await requireWorkspace((await params).ws);
  return <NotBuiltYet title="Export" screen="ED-03 Export" milestone={5.1} />;
}
