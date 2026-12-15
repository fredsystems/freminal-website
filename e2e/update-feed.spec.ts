import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { latestReleaseSchema } from "../src/utils/update-feed.ts";

const manifest = JSON.parse(
  readFileSync("test/fixtures/site-data/stable/manifest.json", "utf8"),
) as {
  version: string;
  tag: string;
};
const assets = JSON.parse(
  readFileSync("test/fixtures/site-data/stable/assets.json", "utf8"),
) as unknown[];

test("/v1/latest.json describes the stable release in the update check's format", async ({
  request,
}) => {
  const response = await request.get("/v1/latest.json");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^application\/json/);

  const feed = latestReleaseSchema.parse(await response.json());
  expect(feed.version).toBe(manifest.version);
  expect(feed.tag).toBe(manifest.tag);
  expect(feed.assets).toHaveLength(assets.length);
  expect(feed.sha256sums_url).toBe(
    `https://github.com/fredsystems/freminal/releases/download/${manifest.tag}/SHA256SUMS`,
  );
});
