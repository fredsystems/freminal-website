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
  /** The `FREMINAL_STABLE_PIN` repository variable; unset or empty means unpinned. */
  stablePin?: string | undefined;
  /** The `FREMINAL_NIGHTLY_PIN` repository variable; unset or empty means unpinned. */
  nightlyPin?: string | undefined;
}

/** What a run syncs, and what to tell the maintainer about it. */
export interface RunPlan {
  requests: SyncRequest[];
  /** Informational: a pin in effect, a dispatch ignored because of one. */
  notices: string[];
  /** A manual sync that the next scheduled run will undo. */
  warnings: string[];
  /** Channels that cannot run, such as one with an invalid pin. */
  failures: ChannelFailure[];
}

/** A channel that failed, and why; the other channels still run. */
export interface ChannelFailure {
  channel: Channel;
  message: string;
}

/** The repository variable that pins each channel. */
const PIN_VARIABLES: Record<Channel, string> = {
  stable: "FREMINAL_STABLE_PIN",
  nightly: "FREMINAL_NIGHTLY_PIN",
};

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

/** The channel's pin, validated, or `null` when the variable is unset or empty. */
function parsePin(channel: Channel, value: string | undefined): string | null {
  if (value === undefined || value === "") {
    return null;
  }
  try {
    return parseTag(channel, value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SyncError(`repository variable ${PIN_VARIABLES[channel]} is invalid: ${reason}`);
  }
}

/**
 * What a run syncs:
 *
 * - `repository_dispatch` (freminal published a bundle): that channel, tag
 *   and hash, unless the channel is pinned to another tag;
 * - `schedule` (the daily catch-up): both channels, each at its pin or, when
 *   unpinned, its newest release;
 * - `workflow_dispatch` (a maintainer): the chosen channel, at the given tag,
 *   or else at its pin or newest release. An explicit tag is applied even
 *   against a pin (that is how a channel is rolled back), with a warning that
 *   the pin decides the next scheduled run.
 *
 * A pin that is not a valid tag of its channel fails that channel (in
 * `failures`) before anything changes; the other channel still runs. A bad
 * event, channel, tag or hash fails the whole run.
 */
export function planRuns(env: SyncEnv): RunPlan {
  const plan: RunPlan = { requests: [], notices: [], warnings: [], failures: [] };
  const pinVariables: Record<Channel, string | undefined> = {
    stable: env.stablePin,
    nightly: env.nightlyPin,
  };

  // A channel's pin, or `undefined` (recorded as that channel's failure)
  // when the variable is invalid. Each channel's pin is read only when that
  // channel runs, so a bad pin never stops the other channel.
  const pinFor = (channel: Channel): string | null | undefined => {
    try {
      return parsePin(channel, pinVariables[channel]);
    } catch (error) {
      plan.failures.push({
        channel,
        message: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  };
  const atPinOrNewest = (channel: Channel): void => {
    const pin = pinFor(channel);
    if (pin === undefined) {
      return;
    }
    if (pin !== null) {
      plan.notices.push(`${channel} is pinned to ${pin}`);
    }
    plan.requests.push({ channel, tag: pin, expectedSha256: null });
  };

  switch (env.event) {
    case "repository_dispatch": {
      const channel = parseChannel(env.payloadChannel);
      const tag = parseTag(channel, env.payloadTag);
      const expectedSha256 = parseSha256(env.payloadSha256);
      const pin = pinFor(channel);
      if (pin === undefined) {
        return plan;
      }
      if (pin !== null && pin !== tag) {
        plan.notices.push(`${channel} is pinned to ${pin}; ignoring the dispatch for ${tag}`);
      } else {
        plan.requests.push({ channel, tag, expectedSha256 });
      }
      return plan;
    }
    case "schedule":
      for (const channel of CHANNELS) {
        atPinOrNewest(channel);
      }
      return plan;
    case "workflow_dispatch": {
      const channel = parseChannel(env.inputChannel);
      if (env.inputTag === undefined || env.inputTag === "") {
        atPinOrNewest(channel);
        return plan;
      }
      const tag = parseTag(channel, env.inputTag);
      const pin = pinFor(channel);
      if (pin === undefined) {
        return plan;
      }
      if (pin !== null && pin !== tag) {
        plan.warnings.push(
          `${channel} is pinned to ${pin}; the next scheduled run syncs ${pin}, not ${tag}`,
        );
      }
      plan.requests.push({ channel, tag, expectedSha256: null });
      return plan;
    }
    default:
      throw new SyncError(`the sync does not run on the ${JSON.stringify(env.event)} event`);
  }
}
