import { describe, expect, it } from "vitest";
import { checkAssetUrl, githubSource, MAX_DOWNLOAD_BYTES } from "../github.ts";

const PREFIX = "https://github.com/fredsystems/freminal/releases/download/";

describe("checkAssetUrl", () => {
  it("accepts a freminal release asset", () => {
    expect(checkAssetUrl(`${PREFIX}nightly-20261215/site-data.tar.gz`)).toBe(
      `${PREFIX}nightly-20261215/site-data.tar.gz`,
    );
  });

  it.each([
    ["not a URL", "site-data.tar.gz"],
    ["plain http", "http://github.com/fredsystems/freminal/releases/download/v1.0.0/x"],
    [
      "another host",
      "https://github.com.evil.example/fredsystems/freminal/releases/download/v1.0.0/x",
    ],
    [
      "a host suffix trick",
      "https://github.com@evil.example/fredsystems/freminal/releases/download/v1.0.0/x",
    ],
    ["another port", "https://github.com:8443/fredsystems/freminal/releases/download/v1.0.0/x"],
    [
      "another repository",
      "https://github.com/fredsystems/freminal-evil/releases/download/v1.0.0/x",
    ],
    ["a path that climbs out", `${PREFIX}../../../evil/x`],
    ["an encoded climb", `${PREFIX}%2e%2e/%2e%2e/%2e%2e/evil/x`],
    ["credentials", "https://user:pass@github.com/fredsystems/freminal/releases/download/v1.0.0/x"],
    ["the bare prefix", PREFIX],
  ])("refuses %s", (_label, url) => {
    expect(() => checkAssetUrl(url)).toThrow(/refusing to download/);
  });
});

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

function recordingFetch(respond: (url: string) => Response): {
  fetch: FetchFn;
  calls: [string, RequestInit][];
} {
  const calls: [string, RequestInit][] = [];
  return {
    calls,
    fetch: (url, init) => {
      calls.push([url, init ?? {}]);
      return Promise.resolve(respond(url));
    },
  };
}

function release(tag: string): unknown {
  return { tag_name: tag, prerelease: true, draft: false, assets: [] };
}

describe("githubSource.listReleases", () => {
  it("reads every page, with the token on API requests", async () => {
    const pages = new Map<string, unknown[]>([
      [
        "1",
        Array.from({ length: 100 }, (_, i) => release(`nightly-2026${String(i).padStart(4, "0")}`)),
      ],
      ["2", [release("nightly-20261215")]],
    ]);
    const { fetch, calls } = recordingFetch((url) => {
      const page = new URL(url).searchParams.get("page") ?? "";
      return Response.json(pages.get(page) ?? []);
    });

    const releases = await githubSource("tok", fetch).listReleases();

    expect(releases).toHaveLength(101);
    expect(calls.map(([url]) => new URL(url).searchParams.get("page"))).toEqual(["1", "2"]);
    expect(new Headers(calls[0]?.[1].headers).get("Authorization")).toBe("Bearer tok");
  });

  it("sends no token when there is none", async () => {
    const { fetch, calls } = recordingFetch(() => Response.json([]));
    await githubSource(undefined, fetch).listReleases();
    expect(new Headers(calls[0]?.[1].headers).has("Authorization")).toBe(false);
  });

  it("refuses an API error", async () => {
    const { fetch } = recordingFetch(() => new Response("no", { status: 403 }));
    await expect(githubSource(undefined, fetch).listReleases()).rejects.toThrow(/HTTP 403/);
  });

  it("refuses to page forever", async () => {
    const full = Array.from({ length: 100 }, () => release("nightly-20261215"));
    const { fetch } = recordingFetch(() => Response.json(full));
    await expect(githubSource(undefined, fetch).listReleases()).rejects.toThrow(/more than/);
  });
});

describe("githubSource.download", () => {
  const url = `${PREFIX}v1.0.0/site-data.tar.gz`;

  it("downloads an asset without the token", async () => {
    const { fetch, calls } = recordingFetch(() => new Response(new Uint8Array([1, 2, 3])));
    const bytes = await githubSource("tok", fetch).download(url);
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(new Headers(calls[0]?.[1].headers).has("Authorization")).toBe(false);
  });

  it("refuses a URL outside freminal's releases without fetching it", async () => {
    const { fetch, calls } = recordingFetch(() => new Response("x"));
    await expect(githubSource(undefined, fetch).download("https://evil.example/x")).rejects.toThrow(
      /refusing to download/,
    );
    expect(calls).toEqual([]);
  });

  it("refuses an HTTP error", async () => {
    const { fetch } = recordingFetch(() => new Response("gone", { status: 404 }));
    await expect(githubSource(undefined, fetch).download(url)).rejects.toThrow(/HTTP 404/);
  });

  it("refuses a Content-Length over the cap before reading", async () => {
    const { fetch } = recordingFetch(
      () => new Response("x", { headers: { "Content-Length": String(MAX_DOWNLOAD_BYTES + 1) } }),
    );
    await expect(githubSource(undefined, fetch).download(url)).rejects.toThrow(/larger than/);
  });

  it("refuses a body that grows past the cap while reading", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_DOWNLOAD_BYTES) {
          controller.close();
          return;
        }
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const { fetch } = recordingFetch(() => new Response(body));
    await expect(githubSource(undefined, fetch).download(url)).rejects.toThrow(/larger than/);
    expect(sent).toBeLessThanOrEqual(MAX_DOWNLOAD_BYTES + 2 * chunk.length);
  });

  it("accepts a body exactly at the cap", async () => {
    const { fetch } = recordingFetch(() => new Response(new Uint8Array(MAX_DOWNLOAD_BYTES)));
    const bytes = await githubSource(undefined, fetch).download(url);
    expect(bytes.length).toBe(MAX_DOWNLOAD_BYTES);
  });
});
