import { describe, expect, it } from "vitest";
import { defaultLine, optionAnchor, optionCount } from "../config-reference";
import type { ConfigOption } from "../site-data/schemas";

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
