import { describe, expect, it } from "vitest";
import {
  defaultLine,
  optionAnchor,
  optionCount,
  optionProvenance,
  releasedVersions,
  sectionHomeManager,
} from "../config-reference";
import type { ConfigOption, ConfigOptionV2 } from "../site-data/schemas";

const option = (key: string, value: string | null): ConfigOption => ({
  key,
  type: "string",
  default: value,
  description: "",
  values: [],
  deprecated: false,
});

describe("config reference transforms", () => {
  it("anchor an option by section and key", () => {
    expect(optionAnchor("font", "line_height")).toBe("font-line_height");
    expect(optionAnchor("a.b", "c d")).toBe("a-b-c-d");
  });

  it("write the default as a config.toml line, or nothing when unset", () => {
    expect(defaultLine(option("shape", '"block"'))).toBe('shape = "block"');
    expect(defaultLine(option("family", null))).toBeNull();
  });

  it("count every option across sections", () => {
    expect(optionCount([{ options: [1, 2] }, { options: [] }, { options: [3] }])).toBe(3);
  });
});

describe("option provenance", () => {
  const v2 = (fields: Partial<ConfigOptionV2>): ConfigOptionV2 => ({
    ...option("shape", '"block"'),
    since: "0.1.0",
    settings: [],
    home_manager: null,
    ...fields,
  });
  const released = new Set(["0.1.0", "0.13.3"]);

  it("is absent for version 1 data, which does not carry it", () => {
    expect(optionProvenance(option("shape", '"block"'), released)).toBeNull();
    expect(sectionHomeManager({ key: "cursor", description: "", options: [] })).toBeNull();
  });

  it("marks a since version as released only when the changelog lists it", () => {
    expect(optionProvenance(v2({ since: "0.13.3" }), released)?.since).toEqual({
      version: "0.13.3",
      released: true,
    });
    expect(optionProvenance(v2({ since: "0.14.0" }), released)?.since).toEqual({
      version: "0.14.0",
      released: false,
    });
  });

  it("writes each Settings place as a trail, the group only when there is one", () => {
    const trails = optionProvenance(
      v2({
        settings: [
          { tab: "Bell", group: null },
          { tab: "Notifications", group: "Bell" },
        ],
      }),
      released,
    )?.settings;
    expect(trails).toEqual([
      ["Settings", "Bell"],
      ["Settings", "Notifications", "Bell"],
    ]);
    // No place in the Settings window: the config file is the only way.
    expect(optionProvenance(v2({ settings: [] }), released)?.settings).toEqual([]);
  });

  it("passes the Home Manager path through, or null", () => {
    expect(optionProvenance(v2({ home_manager: "programs.x.y" }), released)?.homeManager).toBe(
      "programs.x.y",
    );
    expect(optionProvenance(v2({}), released)?.homeManager).toBeNull();
    expect(
      sectionHomeManager({ key: "font", description: "", options: [], home_manager: "programs.x" }),
    ).toBe("programs.x");
  });

  it("collects the changelog's released versions", () => {
    const versions = releasedVersions({
      released: [
        { version: "0.13.3", date: "2026-12-21", highlights: "", entries: [] },
        { version: "0.1.0", date: "2026-01-01", highlights: "", entries: [] },
      ],
      unreleased: [],
    });
    expect([...versions]).toEqual(["0.13.3", "0.1.0"]);
  });
});
