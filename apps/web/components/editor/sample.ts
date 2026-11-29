import { photoSrc, type PhotoKey } from "@nelio/ui";
import type { EditorData } from "@/lib/editor";

const P = (n: number) => photoSrc(`p${n}` as PhotoKey);

/** Sample data for the development preview and loading state of ED-01 (the Editor board's six projects). */
export const EDITOR_SAMPLE: EditorData = {
  any: true,
  storage: { label: "38 of 100 GB", level: "ok" },
  items: [
    { id: "1", title: "Budget myths · edit", sub: "0:42 · edited 2 min ago", status: { label: "Draft", tone: "neutral" }, poster: P(1), overlay: "STOP THIS", href: "#" },
    { id: "2", title: "Jollof on a budget", sub: "0:58 · yesterday", status: { label: "Exported", tone: "ok" }, poster: P(1), overlay: "JOLLOF", href: "#" },
    { id: "3", title: "Rent hacks part 2", sub: "0:35 · 2 days ago", status: { label: "Draft", tone: "neutral" }, poster: P(3), overlay: "RENT", href: "#" },
    { id: "4", title: "Weekly recap", sub: "1:20 · last week", status: { label: "Exported", tone: "ok" }, poster: P(5), overlay: "RECAP", href: "#" },
    { id: "5", title: "Chef Kemi · Ep 4 dub (FR)", sub: "0:31 · last week", status: { label: "Translated", tone: "blue" }, poster: P(4), overlay: "EP 4", href: "#" },
    { id: "6", title: "Product reveal", sub: "0:15 · Generate", status: { label: "Draft", tone: "neutral" }, poster: P(6), overlay: "NEW", href: "#" },
  ],
};
