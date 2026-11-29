import "server-only";
import { db } from "@nelio/db";
import { EDITOR_ORIGIN_LABEL, editedAgo, editorProjectStatus, formatDuration, parseTimeline, type StorageLevel } from "@nelio/domain";
import type { Tone } from "@nelio/ui";
import { poster } from "@/lib/media";
import { orgStorage } from "@/lib/storage-usage";

export const EDITOR_FILTERS = ["all", "drafts", "exported", "shared"] as const;
export type EditorFilter = (typeof EDITOR_FILTERS)[number];
export const EDITOR_FILTER_LABEL: Record<EditorFilter, string> = { all: "All", drafts: "Drafts", exported: "Exported", shared: "Shared with me" };

const STATUS_TONE: Record<ReturnType<typeof editorProjectStatus>, Tone> = { Draft: "neutral", Exported: "ok", Translated: "blue" };

export interface EditorCard {
  id: string;
  title: string;
  sub: string;
  status: { label: ReturnType<typeof editorProjectStatus>; tone: Tone };
  poster: string | null;
  /** The hook drawn over the poster, two words in capitals as on the board ("STOP THIS"). */
  overlay: string | null;
  href: string;
}

export interface EditorData {
  items: EditorCard[];
  /** Whether the workspace has any project at all (Empty state), whatever the filter. */
  any: boolean;
  storage: { label: string; level: StorageLevel };
}

const overlayOf = (hook: string) => hook.trim() ? hook.trim().toUpperCase().split(/\s+/).slice(0, 2).join(" ") : null;

/** ED-01 from real data: the workspace's editor projects, last edited first. */
export async function loadEditorProjects(workspaceId: string, orgId: string, filter: EditorFilter, base: string, now = new Date()): Promise<EditorData> {
  const client = db();
  const [ws, rows, any, storage] = await Promise.all([
    client.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } }),
    // Sharing between teammates arrives with approvals (Milestone 7, D-4S-1), so "Shared with me" is empty until then.
    filter === "shared"
      ? []
      : client.editorProject.findMany({
          where: { workspaceId, deletedAt: null, ...(filter === "exported" ? { renders: { some: { status: "ready" } } } : filter === "drafts" ? { renders: { none: { status: "ready" } }, origin: { not: "translation" } } : {}) },
          orderBy: { updatedAt: "desc" },
          take: 60,
          select: { id: true, name: true, durationMs: true, origin: true, coverAssetId: true, timeline: true, updatedAt: true, _count: { select: { renders: { where: { status: "ready" } } } } },
        }),
    client.editorProject.count({ where: { workspaceId, deletedAt: null } }),
    orgStorage(orgId),
  ]);
  const items: EditorCard[] = [];
  for (const p of rows) {
    const exported = p._count.renders > 0;
    const label = editorProjectStatus({ exported, translatedFrom: p.origin === "translation" ? p.origin : null });
    const t = parseTimeline(p.timeline);
    const origin = EDITOR_ORIGIN_LABEL[p.origin];
    items.push({
      id: p.id,
      title: p.name,
      sub: `${formatDuration(p.durationMs / 1000, "clock")} · ${!exported && origin && p.origin !== "translation" ? origin : editedAgo(p.updatedAt, now, ws.timezone)}`,
      status: { label, tone: STATUS_TONE[label] },
      poster: p.coverAssetId ? await poster(workspaceId, p.coverAssetId) : null,
      overlay: t.ok ? overlayOf(t.timeline.hook) : null,
      href: `${base}/${p.id}`,
    });
  }
  return { items, any: any > 0, storage: { label: storage.label, level: storage.level } };
}
