import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Likeness, LikenessLoading } from "@/components/consent/likeness";
import { SAMPLE_INCOMING, SAMPLE_LIKENESS } from "@/components/consent/sample";
import { devUiEnabled } from "@/lib/dev-ui";
import { PreviewShell } from "../workspace-sample";

export const metadata: Metadata = { title: "ST-11 preview", robots: { index: false } };

/** Development-only preview of ST-11: ?state=filled|empty|loading|verify|revoke|incoming|gated. */
export default async function LikenessPreview({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!devUiEnabled()) notFound();
  const state = (await searchParams).state ?? "filled";
  const empty = { ...SAMPLE_LIKENESS, likeness: null, voice: null, grants: [] };
  const d = state === "empty" || state === "gated" ? empty : state === "incoming" ? { ...SAMPLE_LIKENESS, incoming: SAMPLE_INCOMING } : SAMPLE_LIKENESS;
  return (
    <PreviewShell active="ST-10">
      {state === "loading" ? <LikenessLoading /> : <Likeness key={state} d={d} live={false} preview={state === "verify" ? { dialog: "verify" } : state === "gated" ? { dialog: "verify", gated: true } : state === "revoke" ? { dialog: "revoke" } : undefined} />}
    </PreviewShell>
  );
}
