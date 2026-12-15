/**
 * The sync's inputs: which channels to sync, and to which release.
 *
 * Every value here can come from outside the repository (a
 * `repository_dispatch` payload, a `workflow_dispatch` input), so each is
 * checked against an exact pattern before anything uses it.
 */

import { SyncError } from "./errors.ts";

export type Channel = "stable" | "nightly";

/** Both channels, in the order a scheduled run syncs them. */
export const CHANNELS: readonly Channel[] = ["stable", "nightly"];

/** A stable release tag: `v` plus a version, optionally with a pre-release suffix. */
export const STABLE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$/;

/** A nightly prerelease tag: `nightly-YYYYMMDD`, with `.N` for a same-day rebuild. */
export const NIGHTLY_TAG = /^nightly-[0-9]{8}(\.[0-9]+)?$/;

const SHA256 = /^[0-9a-f]{64}$/;

/** One channel to sync. */
export interface SyncRequest {
  channel: Channel;
  /** The release to sync, or `null` for the channel's newest release with a bundle. */
  tag: string | null;
  /** The bundle hash a dispatch announced, or `null` when there was no dispatch. */
  expectedSha256: string | null;
}

/** The workflow's trigger and the raw values it carries. */
export interface SyncEnv {
  event: string;
  payloadChannel?: string | undefined;
  payloadTag?: string | undefined;
  payloadSha256?: string | undefined;
  inputChannel?: string | undefined;
  inputTag?: string | undefined;
}

export function parseChannel(value: string | undefined): Channel {
  if (value === "stable" || value === "nightly") {
    return value;
  }
  throw new SyncError(`channel ${JSON.stringify(value ?? "")} is neither "stable" nor "nightly"`);
}

/** Checks that `value` is a tag of `channel`'s form. */
export function parseTag(channel: Channel, value: string | undefined): string {
  const pattern = channel === "stable" ? STABLE_TAG : NIGHTLY_TAG;
  if (value !== undefined && pattern.test(value)) {
    return value;
  }
  throw new SyncError(`tag ${JSON.stringify(value ?? "")} is not a ${channel} release tag`);
}

export function parseSha256(value: string | undefined): string {
  if (value !== undefined && SHA256.test(value)) {
    return value;
  }
  throw new SyncError(`${JSON.stringify(value ?? "")} is not a SHA-256 (64 lowercase hex digits)`);
}

/**
 * What a run syncs:
 *
 * - `repository_dispatch` (freminal published a bundle): that channel, tag
 *   and hash;
 * - `schedule` (the daily catch-up): the newest release of both channels;
 * - `workflow_dispatch` (a maintainer): the chosen channel, at the given tag
 *   or the newest.
 */
export function planRuns(env: SyncEnv): SyncRequest[] {
  switch (env.event) {
    case "repository_dispatch": {
      const channel = parseChannel(env.payloadChannel);
      return [
        {
          channel,
          tag: parseTag(channel, env.payloadTag),
          expectedSha256: parseSha256(env.payloadSha256),
        },
      ];
    }
    case "schedule":
      return CHANNELS.map((channel) => ({ channel, tag: null, expectedSha256: null }));
    case "workflow_dispatch": {
      const channel = parseChannel(env.inputChannel);
      const tag =
        env.inputTag === undefined || env.inputTag === "" ? null : parseTag(channel, env.inputTag);
      return [{ channel, tag, expectedSha256: null }];
    }
    default:
      throw new SyncError(`the sync does not run on the ${JSON.stringify(env.event)} event`);
  }
}
