import { Ghost } from "@nelio/ui";
import { EditorWorkspace } from "@/components/editor/workspace/editor-workspace";
import { WORKSPACE_SAMPLE } from "@/components/editor/workspace/sample";

/** ED-02 Loading: the workspace itself, ghosted. */
export default function Loading() {
  return <Ghost><EditorWorkspace d={WORKSPACE_SAMPLE} hrefs={{ list: "#", export: "#" }} /></Ghost>;
}
