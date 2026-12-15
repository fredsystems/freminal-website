import { describe, expect, it } from "vitest";
import { parseChannel, parseSha256, parseTag, planRuns, type SyncEnv } from "../inputs.ts";

const SHA = "a".repeat(64);

describe("parseChannel", () => {
  it("accepts exactly stable and nightly", () => {
    expect(parseChannel("stable")).toBe("stable");
    expect(parseChannel("nightly")).toBe("nightly");
  });

  it.each(["", "Stable", "beta", "stable nightly", "stable\n", "../stable"])(
    "refuses %j",
    (value) => {
      expect(() => parseChannel(value)).toThrow(/channel/);
    },
  );
});

describe("parseTag", () => {
  it.each(["v0.13.2", "v1.0.0-beta.2", "v10.20.30-rc1"])("accepts stable tag %s", (tag) => {
    expect(parseTag("stable", tag)).toBe(tag);
  });

  it.each(["nightly-20261215", "nightly-20261215.2"])("accepts nightly tag %s", (tag) => {
    expect(parseTag("nightly", tag)).toBe(tag);
  });

  it.each(["", "0.13.2", "v0.13", "v0.13.2-", "v0.13.2;rm -rf /", "v0.13.2\n", "nightly-20261215"])(
    "refuses %j on the stable channel",
    (tag) => {
      expect(() => parseTag("stable", tag)).toThrow(/tag/);
    },
  );

  it.each(["", "nightly-2026121", "nightly-20261215.", "nightly-20261215-x", "v0.13.2", "$(id)"])(
    "refuses %j on the nightly channel",
    (tag) => {
      expect(() => parseTag("nightly", tag)).toThrow(/tag/);
    },
  );
});

describe("parseSha256", () => {
  it("accepts 64 lowercase hex digits", () => {
    expect(parseSha256(SHA)).toBe(SHA);
  });

  it.each(["", "a".repeat(63), "a".repeat(65), "A".repeat(64), `${"a".repeat(63)}g`, `${SHA}\n`])(
    "refuses %j",
    (value) => {
      expect(() => parseSha256(value)).toThrow(/SHA-256/);
    },
  );
});

/** The requests `planRuns` makes for `env`. */
function requests(env: SyncEnv): unknown {
  return planRuns(env).requests;
}

describe("planRuns", () => {
  it("syncs the dispatched channel, tag and hash", () => {
    expect(
      planRuns({
        event: "repository_dispatch",
        payloadChannel: "nightly",
        payloadTag: "nightly-20261215",
        payloadSha256: SHA,
      }),
    ).toEqual({
      requests: [{ channel: "nightly", tag: "nightly-20261215", expectedSha256: SHA }],
      notices: [],
      warnings: [],
    });
  });

  it("refuses a dispatch with a bad channel, tag or hash", () => {
    const good = {
      event: "repository_dispatch",
      payloadChannel: "stable",
      payloadTag: "v0.13.2",
      payloadSha256: SHA,
    };
    expect(() => planRuns({ ...good, payloadChannel: "main" })).toThrow(/channel/);
    expect(() => planRuns({ ...good, payloadTag: "nightly-20261215" })).toThrow(/tag/);
    expect(() => planRuns({ ...good, payloadTag: undefined })).toThrow(/tag/);
    expect(() => planRuns({ ...good, payloadSha256: "abc" })).toThrow(/SHA-256/);
    expect(() => planRuns({ ...good, payloadSha256: undefined })).toThrow(/SHA-256/);
  });

  it("syncs the newest of both channels on the schedule", () => {
    expect(requests({ event: "schedule" })).toEqual([
      { channel: "stable", tag: null, expectedSha256: null },
      { channel: "nightly", tag: null, expectedSha256: null },
    ]);
    expect(requests({ event: "schedule", stablePin: "", nightlyPin: "" })).toEqual([
      { channel: "stable", tag: null, expectedSha256: null },
      { channel: "nightly", tag: null, expectedSha256: null },
    ]);
  });

  it("syncs the chosen channel, and the newest release when no tag is given", () => {
    expect(requests({ event: "workflow_dispatch", inputChannel: "nightly", inputTag: "" })).toEqual(
      [{ channel: "nightly", tag: null, expectedSha256: null }],
    );
    expect(
      requests({ event: "workflow_dispatch", inputChannel: "stable", inputTag: "v0.13.2" }),
    ).toEqual([{ channel: "stable", tag: "v0.13.2", expectedSha256: null }]);
  });

  it("refuses a manual run with a bad channel or tag", () => {
    expect(() => planRuns({ event: "workflow_dispatch", inputChannel: "" })).toThrow(/channel/);
    expect(() =>
      planRuns({ event: "workflow_dispatch", inputChannel: "nightly", inputTag: "v0.13.2" }),
    ).toThrow(/tag/);
  });

  it("refuses any other event", () => {
    expect(() => planRuns({ event: "push" })).toThrow(/event/);
  });
});

describe("planRuns with a pinned channel", () => {
  it("syncs the pin on the schedule, and the newest for an unpinned channel", () => {
    expect(planRuns({ event: "schedule", stablePin: "v0.13.1" })).toEqual({
      requests: [
        { channel: "stable", tag: "v0.13.1", expectedSha256: null },
        { channel: "nightly", tag: null, expectedSha256: null },
      ],
      notices: ["stable is pinned to v0.13.1"],
      warnings: [],
    });
    expect(requests({ event: "schedule", nightlyPin: "nightly-20261214.2" })).toEqual([
      { channel: "stable", tag: null, expectedSha256: null },
      { channel: "nightly", tag: "nightly-20261214.2", expectedSha256: null },
    ]);
  });

  it("ignores a dispatch for another tag of a pinned channel", () => {
    expect(
      planRuns({
        event: "repository_dispatch",
        payloadChannel: "nightly",
        payloadTag: "nightly-20261216",
        payloadSha256: SHA,
        nightlyPin: "nightly-20261214",
      }),
    ).toEqual({
      requests: [],
      notices: [
        "nightly is pinned to nightly-20261214; ignoring the dispatch for nightly-20261216",
      ],
      warnings: [],
    });
  });

  it("syncs a dispatch for the pinned tag, and a dispatch for an unpinned channel", () => {
    expect(
      requests({
        event: "repository_dispatch",
        payloadChannel: "nightly",
        payloadTag: "nightly-20261214",
        payloadSha256: SHA,
        nightlyPin: "nightly-20261214",
      }),
    ).toEqual([{ channel: "nightly", tag: "nightly-20261214", expectedSha256: SHA }]);
    expect(
      requests({
        event: "repository_dispatch",
        payloadChannel: "stable",
        payloadTag: "v0.13.2",
        payloadSha256: SHA,
        nightlyPin: "nightly-20261214",
      }),
    ).toEqual([{ channel: "stable", tag: "v0.13.2", expectedSha256: SHA }]);
  });

  it("applies a manual run's explicit tag, warning that the pin decides the next scheduled run", () => {
    expect(
      planRuns({
        event: "workflow_dispatch",
        inputChannel: "stable",
        inputTag: "v0.13.2",
        stablePin: "v0.13.1",
      }),
    ).toEqual({
      requests: [{ channel: "stable", tag: "v0.13.2", expectedSha256: null }],
      notices: [],
      warnings: ["stable is pinned to v0.13.1; the next scheduled run syncs v0.13.1, not v0.13.2"],
    });
  });

  it("syncs the pin on a manual run without a tag", () => {
    expect(
      planRuns({ event: "workflow_dispatch", inputChannel: "stable", stablePin: "v0.13.1" }),
    ).toEqual({
      requests: [{ channel: "stable", tag: "v0.13.1", expectedSha256: null }],
      notices: ["stable is pinned to v0.13.1"],
      warnings: [],
    });
  });

  it.each([
    ["stablePin", "nightly-20261214"],
    ["stablePin", "0.13.1"],
    ["nightlyPin", "v0.13.1"],
    ["nightlyPin", "nightly-latest"],
  ])("refuses an invalid %s %j on every event", (pin, value) => {
    const message = new RegExp(
      `${pin === "stablePin" ? "FREMINAL_STABLE_PIN" : "FREMINAL_NIGHTLY_PIN"}.*not a`,
    );
    expect(() => planRuns({ event: "schedule", [pin]: value })).toThrow(message);
    expect(() =>
      planRuns({
        event: "repository_dispatch",
        payloadChannel: "stable",
        payloadTag: "v0.13.2",
        payloadSha256: SHA,
        [pin]: value,
      }),
    ).toThrow(message);
    expect(() =>
      planRuns({ event: "workflow_dispatch", inputChannel: "nightly", [pin]: value }),
    ).toThrow(message);
  });
});
