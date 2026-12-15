import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  channelParam,
  channelPaths,
  channelPrefix,
  docsBase,
  preferredChannel,
  presentChannels,
} from "../channels";
import { loadSiteData } from "../load";

const FIXTURE = fileURLToPath(new URL("../../../../test/fixtures/site-data", import.meta.url));
const both = loadSiteData(FIXTURE);
const nightlyOnly = { stable: null, nightly: both.nightly };
const neither = { stable: null, nightly: null };

describe("channel URLs", () => {
  it("put stable at the root and nightly under /nightly", () => {
    expect(channelPrefix("stable")).toBe("");
    expect(channelPrefix("nightly")).toBe("/nightly");
    expect(docsBase("stable")).toBe("/docs");
    expect(docsBase("nightly")).toBe("/nightly/docs");
    expect(channelParam("stable")).toBeUndefined();
    expect(channelParam("nightly")).toBe("nightly");
  });
});

describe("the missing-channel rule", () => {
  it("builds both channels when both are present, stable first", () => {
    expect(presentChannels(both).map((data) => data.channel)).toEqual(["stable", "nightly"]);
    expect(channelPaths(both).map((path) => path.params.channel)).toEqual([undefined, "nightly"]);
    expect(preferredChannel(both)?.channel).toBe("stable");
  });

  it("builds only nightly pages when stable is missing", () => {
    expect(channelPaths(nightlyOnly).map((path) => path.params.channel)).toEqual(["nightly"]);
    expect(preferredChannel(nightlyOnly)?.channel).toBe("nightly");
  });

  it("builds no channel pages when neither is present", () => {
    expect(channelPaths(neither)).toEqual([]);
    expect(preferredChannel(neither)).toBeNull();
  });
});
