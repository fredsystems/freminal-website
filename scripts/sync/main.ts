/**
 * The data sync's entry point, run by `.github/workflows/sync-data.yaml`:
 *
 *     node scripts/sync/main.ts --data-dir freminal-data --work-dir "$RUNNER_TEMP" \
 *       --changes "$RUNNER_TEMP/changes"
 *
 * The trigger and its raw values arrive in the environment (`SYNC_EVENT`,
 * `SYNC_PAYLOAD_CHANNEL`, `SYNC_PAYLOAD_TAG`, `SYNC_PAYLOAD_SHA256`,
 * `SYNC_INPUT_CHANNEL`, `SYNC_INPUT_TAG`) and the channel pins
 * (`SYNC_STABLE_PIN`, `SYNC_NIGHTLY_PIN`), never on the command line, and
 * are validated before use. Each channel that changed is appended to the
 * `--changes` file as `<channel> <tag>`, and `changed=true|false` is written
 * to `$GITHUB_OUTPUT`. Channels run independently: a channel that fails gets
 * an error annotation naming it and makes the run exit non-zero, after the
 * channels that succeeded have been reported. A bad event, channel, tag or
 * hash refuses the whole run.
 *
 * Only I/O lives here: reading the environment, talking to the GitHub API
 * and writing the outputs. The logic is in the modules it calls, which the
 * unit tests cover.
 */

import { appendFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SyncError } from "./errors.ts";
import { githubSource } from "./github.ts";
import { planRuns } from "./inputs.ts";
import { runChannels, summarise } from "./sync.ts";

/** Escapes a message for a workflow command (`::notice::`, `::error::`). */
function annotation(message: string): string {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "data-dir": { type: "string" },
      "work-dir": { type: "string" },
      changes: { type: "string" },
    },
    strict: true,
  });
  const dataDir = values["data-dir"];
  const workDir = values["work-dir"];
  const changesFile = values.changes;
  if (dataDir === undefined || workDir === undefined || changesFile === undefined) {
    throw new SyncError("usage: main.ts --data-dir <dir> --work-dir <dir> --changes <file>");
  }

  const {
    SYNC_EVENT,
    SYNC_PAYLOAD_CHANNEL,
    SYNC_PAYLOAD_TAG,
    SYNC_PAYLOAD_SHA256,
    SYNC_INPUT_CHANNEL,
    SYNC_INPUT_TAG,
    SYNC_STABLE_PIN,
    SYNC_NIGHTLY_PIN,
    GITHUB_TOKEN,
    GITHUB_OUTPUT,
  } = process.env;
  const plan = planRuns({
    event: SYNC_EVENT ?? "",
    payloadChannel: SYNC_PAYLOAD_CHANNEL,
    payloadTag: SYNC_PAYLOAD_TAG,
    payloadSha256: SYNC_PAYLOAD_SHA256,
    inputChannel: SYNC_INPUT_CHANNEL,
    inputTag: SYNC_INPUT_TAG,
    stablePin: SYNC_STABLE_PIN,
    nightlyPin: SYNC_NIGHTLY_PIN,
  });

  const source = githubSource(GITHUB_TOKEN, fetch);
  const log = (message: string): void => {
    console.log(`::notice::${annotation(message)}`);
  };

  for (const message of plan.notices) {
    log(message);
  }
  for (const message of plan.warnings) {
    console.log(`::warning::${annotation(message)}`);
  }

  // Changes and outputs are written before any failure is reported, so the
  // workflow still commits and pushes the channels that succeeded.
  const summary = summarise(await runChannels(plan, { source, dataDir, workDir, log }));
  for (const line of summary.changes) {
    appendFileSync(changesFile, `${line}\n`);
  }
  if (GITHUB_OUTPUT !== undefined && GITHUB_OUTPUT !== "") {
    appendFileSync(GITHUB_OUTPUT, `changed=${summary.changed}\n`);
  }
  for (const error of summary.errors) {
    console.log(`::error::${annotation(`data sync refused ${error}`)}`);
  }
  process.exitCode = summary.exitCode;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.log(`::error::${annotation(`data sync refused: ${message}`)}`);
  process.exitCode = 1;
});
