import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { planRuns } from "../inputs.ts";
import type { Release } from "../releases.ts";
import { type ReleaseSource, runChannels, type SyncLog, summarise, syncChannel } from "../sync.ts";
import { sha256Hex } from "../verify.ts";
import { bundleEntries, manifestJson, type TestEntry, tarGz } from "./tar-builder.ts";

const COMMIT = "5942137a3b97ace25a7708174ef09d3af7c56fce";
const encoder = new TextEncoder();

interface FakeRelease {
  tag: string;
  prerelease: boolean;
  /** The bundle's archive entries; omitted for a release without a bundle. */
  entries?: TestEntry[];
  /** Overrides the SHA256SUMS line for the bundle. */
  sumsSha?: string;
}

/** A release source backed by in-memory releases, recording every download. */
function fakeSource(releases: FakeRelease[]): ReleaseSource & { downloads: string[] } {
  const files = new Map<string, Uint8Array>();
  const list: Release[] = releases.map((r) => {
    const base = `https://example.invalid/${r.tag}`;
    const assets = [{ name: "freminal.deb", url: `${base}/freminal.deb` }];
    if (r.entries) {
      const bundle = tarGz(r.entries);
      files.set(`${base}/site-data.tar.gz`, bundle);
      files.set(
        `${base}/SHA256SUMS`,
        encoder.encode(`${r.sumsSha ?? sha256Hex(bundle)}  site-data.tar.gz\n`),
      );
      assets.push({ name: "site-data.tar.gz", url: `${base}/site-data.tar.gz` });
      assets.push({ name: "SHA256SUMS", url: `${base}/SHA256SUMS` });
    }
    return { tag: r.tag, prerelease: r.prerelease, draft: false, assets };
  });
  const downloads: string[] = [];
  return {
    downloads,
    listReleases: () => Promise.resolve(list),
    download: (url: string) => {
      downloads.push(url);
      const bytes = files.get(url);
      return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`no such file: ${url}`));
    },
  };
}

function bundleSha(entries: TestEntry[]): string {
  return sha256Hex(tarGz(entries));
}

let root = "";
let dataDir = "";
let workDir = "";
let logged: string[] = [];
const log: SyncLog = (message) => {
  logged.push(message);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sync-run-"));
  dataDir = join(root, "freminal-data");
  workDir = join(root, "work");
  mkdirSync(dataDir);
  mkdirSync(workDir);
  writeFileSync(join(dataDir, "README.md"), "kept\n");
  logged = [];
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("syncChannel", () => {
  it("replaces the channel's data and writes its lock", async () => {
    const entries = bundleEntries("nightly", "nightly-20261215");
    mkdirSync(join(dataDir, "nightly", "stale"), { recursive: true });
    writeFileSync(join(dataDir, "nightly", "stale", "old.json"), "{}");
    const source = fakeSource([{ tag: "nightly-20261215", prerelease: true, entries }]);

    const outcome = await syncChannel(
      { channel: "nightly", tag: null, expectedSha256: null },
      { source, dataDir, workDir, log },
    );

    expect(outcome).toEqual({ kind: "applied", channel: "nightly", tag: "nightly-20261215" });
    expect(existsSync(join(dataDir, "nightly", "stale"))).toBe(false);
    expect(readFileSync(join(dataDir, "nightly", "manifest.json"), "utf8")).toBe(
      manifestJson("nightly", "nightly-20261215"),
    );
    expect(readFileSync(join(dataDir, "nightly", "docs", "install.md"), "utf8")).toBe(
      "# Install\n",
    );
    expect(JSON.parse(readFileSync(join(dataDir, "nightly.lock.json"), "utf8"))).toEqual({
      tag: "nightly-20261215",
      commit: COMMIT,
      sha256: bundleSha(entries),
    });
    expect(readFileSync(join(dataDir, "README.md"), "utf8")).toBe("kept\n");
    expect(existsSync(join(dataDir, "stable"))).toBe(false);
  });

  it("is a no-op, without downloading the bundle, when the lock already matches", async () => {
    const entries = bundleEntries("nightly", "nightly-20261215");
    const lock = `${JSON.stringify({ commit: COMMIT, sha256: bundleSha(entries), tag: "nightly-20261215" })}\n`;
    writeFileSync(join(dataDir, "nightly.lock.json"), lock);
    const source = fakeSource([{ tag: "nightly-20261215", prerelease: true, entries }]);

    const outcome = await syncChannel(
      { channel: "nightly", tag: null, expectedSha256: null },
      { source, dataDir, workDir, log },
    );

    expect(outcome).toEqual({ kind: "unchanged", channel: "nightly", tag: "nightly-20261215" });
    expect(source.downloads).toEqual(["https://example.invalid/nightly-20261215/SHA256SUMS"]);
    expect(readFileSync(join(dataDir, "nightly.lock.json"), "utf8")).toBe(lock);
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
  });

  it("is a no-op when no release of the channel has a bundle yet", async () => {
    const source = fakeSource([
      { tag: "v0.13.1", prerelease: false },
      {
        tag: "nightly-20261214",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261214"),
      },
    ]);

    const outcome = await syncChannel(
      { channel: "stable", tag: null, expectedSha256: null },
      { source, dataDir, workDir, log },
    );

    expect(outcome).toEqual({ kind: "no-bundle", channel: "stable" });
    expect(source.downloads).toEqual([]);
    expect(logged.join("\n")).toMatch(/no stable release has a site-data bundle yet/);
    expect(existsSync(join(dataDir, "stable.lock.json"))).toBe(false);
  });

  it("rolls a channel back to an older requested tag", async () => {
    const older = bundleEntries("stable", "v0.13.1");
    const source = fakeSource([
      { tag: "v0.13.2", prerelease: false, entries: bundleEntries("stable", "v0.13.2") },
      { tag: "v0.13.1", prerelease: false, entries: older },
    ]);

    const outcome = await syncChannel(
      { channel: "stable", tag: "v0.13.1", expectedSha256: null },
      { source, dataDir, workDir, log },
    );

    expect(outcome).toEqual({ kind: "applied", channel: "stable", tag: "v0.13.1" });
    expect(readLockTag("stable")).toBe("v0.13.1");
  });

  it("syncs a pinned channel's pin on the schedule even when a newer bundle exists", async () => {
    const source = fakeSource([
      {
        tag: "nightly-20261216",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261216"),
      },
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261215"),
      },
    ]);
    const plan = planRuns({ event: "schedule", nightlyPin: "nightly-20261215" });
    const nightly = plan.requests.find((r) => r.channel === "nightly");
    if (nightly === undefined) {
      throw new Error("the schedule planned no nightly sync");
    }

    const outcome = await syncChannel(nightly, { source, dataDir, workDir, log });

    expect(outcome).toEqual({ kind: "applied", channel: "nightly", tag: "nightly-20261215" });
    expect(readLockTag("nightly")).toBe("nightly-20261215");
  });

  it("refuses a bundle whose hash does not match SHA256SUMS, leaving the data alone", async () => {
    const source = fakeSource([
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261215"),
        sumsSha: "e".repeat(64),
      },
    ]);

    await expect(
      syncChannel(
        { channel: "nightly", tag: null, expectedSha256: null },
        { source, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/does not match SHA256SUMS/);
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
    expect(existsSync(join(dataDir, "nightly.lock.json"))).toBe(false);
  });

  it("refuses a dispatch whose payload hash differs from the release's, before downloading the bundle", async () => {
    const source = fakeSource([
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261215"),
      },
    ]);

    await expect(
      syncChannel(
        { channel: "nightly", tag: "nightly-20261215", expectedSha256: "f".repeat(64) },
        { source, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/does not match the dispatch payload/);
    expect(source.downloads).toEqual(["https://example.invalid/nightly-20261215/SHA256SUMS"]);
  });

  it("accepts a dispatch whose payload hash matches", async () => {
    const entries = bundleEntries("nightly", "nightly-20261215");
    const source = fakeSource([{ tag: "nightly-20261215", prerelease: true, entries }]);

    const outcome = await syncChannel(
      { channel: "nightly", tag: "nightly-20261215", expectedSha256: bundleSha(entries) },
      { source, dataDir, workDir, log },
    );

    expect(outcome.kind).toBe("applied");
  });

  it("refuses a bundle with a traversal entry", async () => {
    const entries: TestEntry[] = [
      ...bundleEntries("nightly", "nightly-20261215"),
      { name: "site-data/../x", data: "x" },
    ];
    const source = fakeSource([{ tag: "nightly-20261215", prerelease: true, entries }]);

    await expect(
      syncChannel(
        { channel: "nightly", tag: null, expectedSha256: null },
        { source, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/\.\./);
    expect(existsSync(join(root, "x"))).toBe(false);
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
  });

  it("refuses a bundle with a symlink entry", async () => {
    const entries: TestEntry[] = [
      ...bundleEntries("nightly", "nightly-20261215"),
      { name: "site-data/docs/link.md", type: "2", linkname: "/etc/passwd" },
    ];
    const source = fakeSource([{ tag: "nightly-20261215", prerelease: true, entries }]);

    await expect(
      syncChannel(
        { channel: "nightly", tag: null, expectedSha256: null },
        { source, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/symbolic link/);
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
  });

  it("refuses a bundle whose manifest names another channel or tag", async () => {
    const wrongChannel = fakeSource([
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("stable", "nightly-20261215"),
      },
    ]);
    await expect(
      syncChannel(
        { channel: "nightly", tag: null, expectedSha256: null },
        { source: wrongChannel, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/channel "stable"/);

    const wrongTag = fakeSource([
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261214"),
      },
    ]);
    await expect(
      syncChannel(
        { channel: "nightly", tag: null, expectedSha256: null },
        { source: wrongTag, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/tag "nightly-20261214"/);
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
  });

  it("refuses a requested tag whose release has no bundle", async () => {
    const source = fakeSource([{ tag: "v0.13.1", prerelease: false }]);
    await expect(
      syncChannel(
        { channel: "stable", tag: "v0.13.1", expectedSha256: null },
        { source, dataDir, workDir, log },
      ),
    ).rejects.toThrow(/no site-data\.tar\.gz/);
  });
});

function readLockTag(channel: string): unknown {
  const lock: unknown = JSON.parse(readFileSync(join(dataDir, `${channel}.lock.json`), "utf8"));
  return typeof lock === "object" && lock !== null && "tag" in lock ? lock.tag : undefined;
}

describe("runChannels", () => {
  it("applies a good channel and reports a failing one, exiting non-zero", async () => {
    const source = fakeSource([
      { tag: "v0.13.2", prerelease: false, entries: bundleEntries("stable", "v0.13.2") },
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: [
          ...bundleEntries("nightly", "nightly-20261215"),
          { name: "site-data/.gitattributes", data: "x" },
        ],
      },
    ]);
    const plan = planRuns({ event: "schedule" });

    const result = await runChannels(plan, { source, dataDir, workDir, log });

    expect(result.applied).toEqual([{ channel: "stable", tag: "v0.13.2" }]);
    expect(result.failures).toEqual([
      { channel: "nightly", message: expect.stringMatching(/not a plain name/) },
    ]);
    expect(readLockTag("stable")).toBe("v0.13.2");
    expect(existsSync(join(dataDir, "nightly"))).toBe(false);
    expect(summarise(result)).toEqual({
      changes: ["stable v0.13.2"],
      changed: true,
      errors: [expect.stringMatching(/^nightly: .*not a plain name/)],
      exitCode: 1,
    });
  });

  it("keeps the plan's failures (an invalid pin) beside the channels it ran", async () => {
    const source = fakeSource([
      {
        tag: "nightly-20261215",
        prerelease: true,
        entries: bundleEntries("nightly", "nightly-20261215"),
      },
    ]);
    const plan = planRuns({ event: "schedule", stablePin: "nightly-20261215" });

    const result = await runChannels(plan, { source, dataDir, workDir, log });

    expect(result.applied).toEqual([{ channel: "nightly", tag: "nightly-20261215" }]);
    expect(summarise(result)).toMatchObject({
      changes: ["nightly nightly-20261215"],
      changed: true,
      errors: [expect.stringMatching(/^stable: .*FREMINAL_STABLE_PIN/)],
      exitCode: 1,
    });
  });

  it("exits zero with nothing changed when every channel is a no-op", async () => {
    const result = await runChannels(planRuns({ event: "schedule" }), {
      source: fakeSource([]),
      dataDir,
      workDir,
      log,
    });
    expect(summarise(result)).toEqual({ changes: [], changed: false, errors: [], exitCode: 0 });
  });
});
