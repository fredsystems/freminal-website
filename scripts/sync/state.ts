/**
 * The bundle's manifest, and the lock file recording what a channel holds.
 *
 * `freminal-data/<channel>.lock.json` is `{commit, sha256, tag}`: the release
 * tag the channel was synced from, the freminal commit the bundle was built
 * at (from its manifest), and the bundle's SHA-256. A sync whose release and
 * hash match the lock has nothing to do.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SyncError } from "./errors.ts";
import type { Channel } from "./inputs.ts";

/**
 * The `manifest.json` `schema_version`s the site's schemas read (the
 * `SCHEMA_VERSIONS` of `src/utils/site-data/schemas.ts`, which a test keeps
 * in step). The sync stays free of Astro imports, so the list is repeated.
 */
export const SCHEMA_VERSIONS = [1, 2] as const;

/** `SCHEMA_VERSIONS` widened, so any number can be looked up in it. */
const READABLE_VERSIONS: readonly number[] = SCHEMA_VERSIONS;

const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export interface Lock {
  tag: string;
  commit: string;
  sha256: string;
}

function readJson(path: string, what: string): unknown {
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new SyncError(`${what} is not valid JSON`);
  }
}

/**
 * Checks the extracted bundle's `manifest.json` in `dir`: a schema version the
 * site reads, for `channel`, from the release tagged `tag`. Returns its commit.
 */
export function checkManifest(dir: string, channel: Channel, tag: string): { commit: string } {
  let manifest: unknown;
  try {
    manifest = readJson(join(dir, "manifest.json"), "the bundle's manifest.json");
  } catch (error) {
    if (error instanceof SyncError) {
      throw error;
    }
    throw new SyncError(`the bundle has no readable manifest.json: ${String(error)}`);
  }
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    throw new SyncError("the bundle's manifest.json is not an object");
  }
  const schemaVersion = "schema_version" in manifest ? manifest.schema_version : undefined;
  if (typeof schemaVersion !== "number" || !READABLE_VERSIONS.includes(schemaVersion)) {
    throw new SyncError(
      `the bundle's manifest has schema_version ${JSON.stringify(schemaVersion)}; the site reads ${SCHEMA_VERSIONS.join(" and ")}`,
    );
  }
  const manifestChannel = "channel" in manifest ? manifest.channel : undefined;
  if (manifestChannel !== channel) {
    throw new SyncError(
      `the bundle's manifest is for channel ${JSON.stringify(manifestChannel)}, not "${channel}"`,
    );
  }
  const manifestTag = "tag" in manifest ? manifest.tag : undefined;
  if (manifestTag !== tag) {
    throw new SyncError(
      `the bundle's manifest is for tag ${JSON.stringify(manifestTag)}, not "${tag}"`,
    );
  }
  const commit = "commit" in manifest ? manifest.commit : undefined;
  if (typeof commit !== "string" || !COMMIT.test(commit)) {
    throw new SyncError("the bundle's manifest has no full commit hash");
  }
  return { commit };
}

/** The lock at `path`, or `null` when the channel has never been synced. */
export function readLock(path: string): Lock | null {
  let lock: unknown;
  try {
    lock = readJson(path, `the lock file ${path}`);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
  if (
    typeof lock !== "object" ||
    lock === null ||
    !("tag" in lock) ||
    !("commit" in lock) ||
    !("sha256" in lock) ||
    typeof lock.tag !== "string" ||
    typeof lock.commit !== "string" ||
    typeof lock.sha256 !== "string" ||
    !SHA256.test(lock.sha256)
  ) {
    throw new SyncError(`the lock file ${path} is not {commit, sha256, tag}`);
  }
  return { tag: lock.tag, commit: lock.commit, sha256: lock.sha256 };
}

/** Writes `lock` to `path` with sorted keys and a trailing newline. */
export function writeLock(path: string, lock: Lock): void {
  const sorted = { commit: lock.commit, sha256: lock.sha256, tag: lock.tag };
  writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Whether `lock` already records the release `tag` with bundle hash `sha256`. */
export function lockMatches(lock: Lock | null, tag: string, sha256: string): boolean {
  return lock !== null && lock.tag === tag && lock.sha256 === sha256;
}
