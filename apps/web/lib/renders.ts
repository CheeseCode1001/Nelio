/**
 * A render belongs to a Clipping Studio project or a Nelio Studio Editor project (D-4S-3). Code that only
 * handles clip renders narrows with this guard; editor exports get their own rows in Exports (Milestone 4S).
 */
export function hasClipProject<T extends { project: unknown }>(r: T): r is T & { project: NonNullable<T["project"]> } {
  return r.project !== null && r.project !== undefined;
}
