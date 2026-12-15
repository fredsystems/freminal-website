/**
 * Syncing one channel of `freminal-data/` from a freminal release.
 *
 * The order is what makes it safe: select the release; read its
 * `SHA256SUMS`; refuse a dispatch whose hash disagrees; stop if the lock
 * already records that release and hash; download the bundle and verify its
 * hash; check every archive entry; extract into a scratch directory; check
 * the manifest; only then replace `freminal-data/<channel>/` and write the
 * lock. A refusal at any step leaves the data directory untouched.
 *
 * Network access is injected (`ReleaseSource`), so tests run offline.
 */

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Channel, ChannelFailure, RunPlan, SyncRequest } from "./inputs.ts";
import { BUNDLE_ASSET, type Release, selectRelease } from "./releases.ts";
import { checkManifest, lockMatches, readLock, writeLock } from "./state.ts";
import { extractEntries, readTarGz } from "./tar.ts";
import { checkPayloadHash, parseSha256Sums, verifyBundleHash } from "./verify.ts";

/** Where releases and their files come from. */
export interface ReleaseSource {
  /** Every release of freminal. */
  listReleases(): Promise<Release[]>;
  /** The bytes of a release asset. */
  download(url: string): Promise<Uint8Array>;
}

export type SyncLog = (message: string) => void;

export interface SyncDeps {
  source: ReleaseSource;
  /** The `freminal-data/` directory. */
  dataDir: string;
  /** A directory for scratch files, outside `dataDir`. */
  workDir: string;
  log: SyncLog;
}

export type SyncOutcome =
  | { kind: "no-bundle"; channel: Channel }
  | { kind: "unchanged"; channel: Channel; tag: string }
  | { kind: "applied"; channel: Channel; tag: string };

const decoder = new TextDecoder();

export async function syncChannel(request: SyncRequest, deps: SyncDeps): Promise<SyncOutcome> {
  const { channel } = request;
  const { source, dataDir, workDir, log } = deps;

  const release = selectRelease(await source.listReleases(), channel, request.tag);
  if (release === null) {
    log(`no ${channel} release has a site-data bundle yet; nothing to sync`);
    return { kind: "no-bundle", channel };
  }

  const published = parseSha256Sums(
    decoder.decode(await source.download(release.sumsUrl)),
    BUNDLE_ASSET,
  );
  checkPayloadHash(published, request.expectedSha256);

  const lockPath = join(dataDir, `${channel}.lock.json`);
  if (lockMatches(readLock(lockPath), release.tag, published)) {
    log(`${channel} already holds ${release.tag} (${published}); nothing to sync`);
    return { kind: "unchanged", channel, tag: release.tag };
  }

  const bundle = await source.download(release.bundleUrl);
  verifyBundleHash(bundle, published, request.expectedSha256);
  const entries = readTarGz(bundle);

  const scratch = mkdtempSync(join(workDir, `sync-${channel}-`));
  try {
    const extracted = extractEntries(entries, scratch);
    const { commit } = checkManifest(extracted, channel, release.tag);

    const target = join(dataDir, channel);
    rmSync(target, { recursive: true, force: true });
    cpSync(extracted, target, { recursive: true });
    writeLock(lockPath, { tag: release.tag, commit, sha256: published });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  log(`${channel} synced to ${release.tag} (${published})`);
  return { kind: "applied", channel, tag: release.tag };
}

/** What a run did, channel by channel. */
export interface RunResult {
  applied: { channel: Channel; tag: string }[];
  failures: ChannelFailure[];
}

/**
 * Syncs each of `plan`'s channels independently: a channel that fails is
 * recorded and the next still runs, so a broken nightly never holds back a
 * good stable (or the reverse). The plan's own failures are carried over.
 */
export async function runChannels(plan: RunPlan, deps: SyncDeps): Promise<RunResult> {
  const result: RunResult = { applied: [], failures: [...plan.failures] };
  for (const request of plan.requests) {
    try {
      const outcome = await syncChannel(request, deps);
      if (outcome.kind === "applied") {
        result.applied.push({ channel: outcome.channel, tag: outcome.tag });
      }
    } catch (error) {
      result.failures.push({
        channel: request.channel,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}

/** What the workflow is told: the changes to commit, and whether the run failed. */
export interface RunSummary {
  /** One `<channel> <tag>` line per applied channel. */
  changes: string[];
  changed: boolean;
  /** One `<channel>: <reason>` per failed channel. */
  errors: string[];
  exitCode: number;
}

export function summarise(result: RunResult): RunSummary {
  return {
    changes: result.applied.map(({ channel, tag }) => `${channel} ${tag}`),
    changed: result.applied.length > 0,
    errors: result.failures.map(({ channel, message }) => `${channel}: ${message}`),
    exitCode: result.failures.length > 0 ? 1 : 0,
  };
}
