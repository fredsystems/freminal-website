import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkManifest, lockMatches, readLock, writeLock } from "../state.ts";
import { manifestJson } from "./tar-builder.ts";

const SHA = "c".repeat(64);
const COMMIT = "5942137a3b97ace25a7708174ef09d3af7c56fce";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sync-state-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("checkManifest", () => {
  function writeManifest(text: string): void {
    writeFileSync(join(dir, "manifest.json"), text);
  }

  it("returns the commit of a manifest for the expected channel and tag", () => {
    writeManifest(manifestJson("nightly", "nightly-20261215"));
    expect(checkManifest(dir, "nightly", "nightly-20261215")).toEqual({ commit: COMMIT });
  });

  it("refuses a manifest for the wrong channel", () => {
    writeManifest(manifestJson("stable", "nightly-20261215"));
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/channel "stable"/);
  });

  it("refuses a manifest for the wrong tag", () => {
    writeManifest(manifestJson("nightly", "nightly-20261214"));
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(
      /tag "nightly-20261214"/,
    );
  });

  it("refuses another schema version", () => {
    writeManifest(manifestJson("nightly", "nightly-20261215", 2));
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/schema_version/);
  });

  it("refuses a missing, unparsable or malformed manifest", () => {
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/manifest\.json/);
    writeManifest("{");
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/not valid JSON/);
    writeManifest("[]");
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/not an object/);
    writeManifest(
      JSON.stringify({
        schema_version: 1,
        channel: "nightly",
        tag: "nightly-20261215",
        commit: "x",
      }),
    );
    expect(() => checkManifest(dir, "nightly", "nightly-20261215")).toThrow(/commit/);
  });
});

describe("lock files", () => {
  it("reads a missing lock as null", () => {
    expect(readLock(join(dir, "nightly.lock.json"))).toBeNull();
  });

  it("writes and reads back a lock, keys sorted", () => {
    const path = join(dir, "nightly.lock.json");
    writeLock(path, { tag: "nightly-20261215", commit: COMMIT, sha256: SHA });
    expect(readFileSync(path, "utf8")).toBe(
      `{\n  "commit": "${COMMIT}",\n  "sha256": "${SHA}",\n  "tag": "nightly-20261215"\n}\n`,
    );
    expect(readLock(path)).toEqual({ tag: "nightly-20261215", commit: COMMIT, sha256: SHA });
  });

  it("refuses a malformed lock rather than treating it as absent", () => {
    const path = join(dir, "nightly.lock.json");
    writeFileSync(path, "{}");
    expect(() => readLock(path)).toThrow(/lock/);
    writeFileSync(path, "nope");
    expect(() => readLock(path)).toThrow(/lock/);
  });

  it("propagates a read error other than a missing file", () => {
    const path = join(dir, "nightly.lock.json");
    mkdirSync(path);
    expect(() => readLock(path)).toThrow();
  });

  it("matches only the same tag and hash", () => {
    const lock = { tag: "nightly-20261215", commit: COMMIT, sha256: SHA };
    expect(lockMatches(lock, "nightly-20261215", SHA)).toBe(true);
    expect(lockMatches(lock, "nightly-20261216", SHA)).toBe(false);
    expect(lockMatches(lock, "nightly-20261215", "d".repeat(64))).toBe(false);
    expect(lockMatches(null, "nightly-20261215", SHA)).toBe(false);
  });
});
