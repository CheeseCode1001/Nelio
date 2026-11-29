"use client";

import { Button } from "@nelio/ui";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "@/components/feedback/toaster";
import { createEditorProjectAction, type EditorSource } from "@/lib/actions/editor";

/**
 * Starts an editor project and opens it: "New project" on ED-01 (a blank 9:16 edit) and "Open in Editor"
 * on CL-03, CL-05 and the Clipping Studio library (from a video, a clip or an export).
 */
export function NewProjectButton({ slug, base, source = { kind: "blank" }, variant, size, arrow, icon = "plus", className, children = "New project" }: {
  /** Absent in previews: the button then does nothing. */
  slug?: string;
  base: string;
  source?: EditorSource;
  variant?: "primary" | "secondary" | "cta" | "ghost";
  size?: "sm" | "md" | "lg";
  arrow?: boolean;
  icon?: "plus" | "file" | null;
  className?: string;
  children?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = () => {
    if (!slug) return;
    start(async () => {
      const r = await createEditorProjectAction(slug, source);
      if (!r.ok) { toast.error("Can’t start this edit", { description: r.error }); return; }
      router.push(`${base}/${r.projectId}`);
    });
  };
  return <Button variant={variant} size={size} arrow={arrow} icon={icon ?? undefined} loading={pending} onClick={go} className={className}>{children}</Button>;
}
