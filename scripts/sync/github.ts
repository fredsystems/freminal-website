/**
 * The real `ReleaseSource`: freminal's releases through the GitHub API, and
 * their assets by download URL. `fetch` is injected so tests run offline.
 */

import { SyncError } from "./errors.ts";
import { parseReleaseList, type Release } from "./releases.ts";
import type { ReleaseSource } from "./sync.ts";

export const SOURCE_REPO = "fredsystems/freminal";

/** The bundle is a few megabytes; nothing the sync downloads comes near this. */
export const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;

const PER_PAGE = 100;
const MAX_PAGES = 50;
const USER_AGENT = "freminal-website-sync";
const ASSET_ORIGIN = "https://github.com";
const ASSET_PATH_PREFIX = `/${SOURCE_REPO}/releases/download/`;

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Refuses any URL that is not one of freminal's release assets, after the
 * URL parser has normalised it (so `..` and `%2e%2e` cannot climb out of the
 * prefix). Returns the normalised URL.
 */
export function checkAssetUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SyncError(`refusing to download ${JSON.stringify(url)}: not a URL`);
  }
  if (
    parsed.origin !== ASSET_ORIGIN ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    !parsed.pathname.startsWith(ASSET_PATH_PREFIX) ||
    parsed.pathname.length === ASSET_PATH_PREFIX.length
  ) {
    throw new SyncError(
      `refusing to download ${JSON.stringify(url)}: not a ${SOURCE_REPO} release asset`,
    );
  }
  return parsed.href;
}

/** Reads `response`'s body, refusing anything over `MAX_DOWNLOAD_BYTES`. */
async function readCapped(response: Response, url: string): Promise<Uint8Array> {
  const tooLarge = (): SyncError =>
    new SyncError(`${url} is larger than ${MAX_DOWNLOAD_BYTES} bytes`);
  const declared = Number(response.headers.get("Content-Length") ?? "0");
  if (declared > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (response.body !== null) {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.length;
      if (total > MAX_DOWNLOAD_BYTES) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function githubSource(token: string | undefined, fetchFn: FetchFn): ReleaseSource {
  const apiHeaders = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
    "X-GitHub-Api-Version": "2022-11-28",
  });
  if (token !== undefined && token !== "") {
    apiHeaders.set("Authorization", `Bearer ${token}`);
  }

  return {
    async listReleases(): Promise<Release[]> {
      const releases: Release[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const url = `https://api.github.com/repos/${SOURCE_REPO}/releases?per_page=${PER_PAGE}&page=${page}`;
        const response = await fetchFn(url, { headers: apiHeaders });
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
      // No token is sent: the repository is public and the download
      // redirects to another host.
      const checked = checkAssetUrl(url);
      const response = await fetchFn(checked, { headers: { "User-Agent": USER_AGENT } });
      if (!response.ok) {
        throw new SyncError(`downloading ${checked} failed: HTTP ${response.status}`);
      }
      return readCapped(response, checked);
    },
  };
}
