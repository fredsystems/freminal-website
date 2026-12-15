/**
 * Checking a downloaded bundle against the hashes published for it: the
 * release's `SHA256SUMS`, and on a dispatch the hash freminal sent with it.
 */

import { createHash } from "node:crypto";
import { SyncError } from "./errors.ts";

/** `sha256sum` output: a hash, a space, then a space (text) or `*` (binary), then the name. */
const SUMS_LINE = /^([0-9a-f]{64}) [ *](.+)$/;

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The hash `sums` (a `SHA256SUMS` file) records for `name`. */
export function parseSha256Sums(sums: string, name: string): string {
  let found: string | null = null;
  for (const line of sums.split("\n")) {
    if (line === "") {
      continue;
    }
    const match = SUMS_LINE.exec(line);
    if (match === null) {
      throw new SyncError(`SHA256SUMS has a malformed line: ${JSON.stringify(line)}`);
    }
    if (match[2] === name) {
      if (found !== null) {
        throw new SyncError(`SHA256SUMS has more than one line for ${name}`);
      }
      found = match[1] ?? null;
    }
  }
  if (found === null) {
    throw new SyncError(`SHA256SUMS has no line for ${name}`);
  }
  return found;
}

/**
 * Refuses unless `expected` (a dispatch payload's hash, when there is one)
 * equals `published` (the release's `SHA256SUMS`). Checked before the bundle
 * is downloaded.
 */
export function checkPayloadHash(published: string, expected: string | null): void {
  if (expected !== null && expected !== published) {
    throw new SyncError(
      `the release's SHA256SUMS records ${published} for the bundle, which does not match the dispatch payload's ${expected}`,
    );
  }
}

/** Refuses unless `bundle` hashes to both `published` and `expected` (when given). */
export function verifyBundleHash(
  bundle: Uint8Array,
  published: string,
  expected: string | null,
): void {
  const actual = sha256Hex(bundle);
  if (actual !== published) {
    throw new SyncError(
      `the downloaded bundle hashes to ${actual}, which does not match SHA256SUMS (${published})`,
    );
  }
  if (expected !== null && actual !== expected) {
    throw new SyncError(
      `the downloaded bundle hashes to ${actual}, which does not match the dispatch payload (${expected})`,
    );
  }
}
