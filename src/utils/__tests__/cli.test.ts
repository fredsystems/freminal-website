import { describe, expect, it } from "vitest";
import { argAnchor, argSignature, isPositional, usageLine } from "../cli";
import type { CliArg } from "../site-data/schemas";

const arg = (partial: Partial<CliArg>): CliArg => ({
  long: null,
  short: null,
  value_name: null,
  help: "",
  default: null,
  possible_values: [],
  ...partial,
});

describe("argSignature", () => {
  it("writes names and the value placeholder as --help does", () => {
    expect(argSignature(arg({ long: "shell", value_name: "SHELL" }))).toBe("--shell <SHELL>");
    expect(argSignature(arg({ long: "hold" }))).toBe("--hold");
    expect(argSignature(arg({ short: "e", value_name: "COMMAND" }))).toBe("-e <COMMAND>");
    expect(argSignature(arg({ short: "c", long: "config", value_name: "FILE" }))).toBe(
      "-c, --config <FILE>",
    );
    expect(argSignature(arg({ value_name: "COMMAND" }))).toBe("<COMMAND>");
  });
});

describe("usageLine", () => {
  it("lists options, then positional arguments", () => {
    expect(
      usageLine({
        name: "freminal",
        about: "",
        args: [arg({ long: "hold" }), arg({ value_name: "COMMAND" })],
      }),
    ).toBe("freminal [OPTIONS] [COMMAND]...");
    expect(usageLine({ name: "x", about: "", args: [] })).toBe("x");
  });
});

describe("arguments", () => {
  it("are positional only without a name", () => {
    expect(isPositional(arg({ value_name: "COMMAND" }))).toBe(true);
    expect(isPositional(arg({ short: "e" }))).toBe(false);
  });

  it("are anchored by their first name", () => {
    expect(argAnchor(arg({ long: "working-directory" }))).toBe("arg-working-directory");
    expect(argAnchor(arg({ short: "e" }))).toBe("arg-e");
    expect(argAnchor(arg({ value_name: "COMMAND" }))).toBe("arg-command");
    expect(argAnchor(arg({}))).toBe("arg-argument");
  });
});
