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
 * to `$GITHUB_OUTPUT`. Any refusal exits non-zero with an error annotation.
 *
 * Only I/O lives here: reading the environment, talking to the GitHub API
 * and writing the outputs. The logic is in the modules it calls, which the
 * unit tests cover.
 */

import { appendFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SyncError } from "./errors.ts";
import { planRuns } from "./inputs.ts";
import { parseReleaseList, type Release } from "./releases.ts";
import { type ReleaseSource, syncChannel } from "./sync.ts";

const SOURCE_REPO = "fredsystems/freminal";
const PER_PAGE = 100;
const MAX_PAGES = 50;

/** Escapes a message for a workflow command (`::notice::`, `::error::`). */
function annotation(message: string): string {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function githubSource(token: string | undefined): ReleaseSource {
  const apiHeaders = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "freminal-website-sync",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  if (token !== undefined && token !== "") {
    apiHeaders.set("Authorization", `Bearer ${token}`);
  }
  const downloadPrefix = `https://github.com/${SOURCE_REPO}/releases/download/`;

  return {
    async listReleases(): Promise<Release[]> {
      const releases: Release[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const url = `https://api.github.com/repos/${SOURCE_REPO}/releases?per_page=${PER_PAGE}&page=${page}`;
        const response = await fetch(url, { headers: apiHeaders });
        if (!response.ok) {
          throw new SyncError(`listing ${SOURCE_REPO}'s releases failed: HTTP ${response.status}`);
        }
        const batch = parseReleaseList(await response.json());
        releases.push(...batch);
        if (batch.length < PER_PAGE) {
          return releases;
        }
      }
      throw new SyncError(
        `${SOURCE_REPO} has more than ${MAX_PAGES * PER_PAGE} releases; raise MAX_PAGES`,
      );
    },

    async download(url: string): Promise<Uint8Array> {
      // Assets come only from freminal's own releases. No token is sent: the
      // repository is public and the download redirects to another host.
      if (!url.startsWith(downloadPrefix)) {
        throw new SyncError(`refusing to download ${url}: not a ${SOURCE_REPO} release asset`);
      }
      const response = await fetch(url, { headers: { "User-Agent": "freminal-website-sync" } });
      if (!response.ok) {
        throw new SyncError(`downloading ${url} failed: HTTP ${response.status}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    },
  };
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

  const source = githubSource(GITHUB_TOKEN);
  const log = (message: string): void => {
    console.log(`::notice::${annotation(message)}`);
  };

  for (const message of plan.notices) {
    log(message);
  }
  for (const message of plan.warnings) {
    console.log(`::warning::${annotation(message)}`);
  }

  let changed = false;
  for (const request of plan.requests) {
    const outcome = await syncChannel(request, { source, dataDir, workDir, log });
    if (outcome.kind === "applied") {
      appendFileSync(changesFile, `${outcome.channel} ${outcome.tag}\n`);
      changed = true;
    }
  }

  if (GITHUB_OUTPUT !== undefined && GITHUB_OUTPUT !== "") {
    appendFileSync(GITHUB_OUTPUT, `changed=${changed}\n`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.log(`::error::${annotation(`data sync refused: ${message}`)}`);
  process.exitCode = 1;
});
