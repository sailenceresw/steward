import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileStore } from "./store";

describe("file store", () => {
  it("starts empty when the file is missing and keeps the update if the disk write fails", () => {
    const dir = mkdtempSync(join(tmpdir(), "steward-store-"));
    const missing = fileStore(join(dir, "missing", "pocket.json"));
    expect(missing.read().runs).toEqual([]);

    const blocked = join(dir, "not-a-directory");
    writeFileSync(blocked, "file");
    const store = fileStore(join(blocked, "pocket.json"));
    expect(store.read().alerts).toEqual([]);
    expect(() => store.update((db) => {
      db.alerts.push({ id: "a", wallet: "w", runId: "r", kind: "due", title: "t", body: "b", createdAt: "2026-12-08T00:00:00.000Z" });
    })).not.toThrow();
    expect(store.read().alerts).toHaveLength(1);
    rmSync(dir, { recursive: true, force: true });
  });
});
