import { describe, expect, it } from "vitest";
import { storageStatus } from "./plans";

const GB = 1_000_000_000;

describe("storageStatus", () => {
  it("writes usage as the boards do", () => {
    expect(storageStatus("creator_pro", 38.4 * GB)).toEqual({ usedBytes: 38.4 * GB, capBytes: 100 * GB, level: "ok", label: "38 of 100 GB" });
    expect(storageStatus("creator_pro", 0).label).toBe("0 of 100 GB");
    expect(storageStatus("free", 0.25 * GB).label).toBe("0.3 of 5 GB");
  });
  it("warns from 90% and stops at the allowance", () => {
    expect(storageStatus("creator_pro", 89.9 * GB).level).toBe("ok");
    expect(storageStatus("creator_pro", 94 * GB)).toMatchObject({ level: "near", label: "94 of 100 GB" });
    expect(storageStatus("creator_pro", 100 * GB)).toMatchObject({ level: "full", label: "100 of 100 GB" });
    expect(storageStatus("creator_pro", 130 * GB)).toMatchObject({ level: "full", label: "100 of 100 GB" });
  });
  it("has no cap on Enterprise", () => {
    expect(storageStatus("enterprise", 4000 * GB)).toMatchObject({ capBytes: null, level: "ok", label: "4000 GB" });
  });
});
