import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSiteData } from "../site-data/load";
import type { VtSequence, VtSource } from "../site-data/schemas";
import { familyLabel, groupByFamily, resolveReference, sequenceTitle, statusCounts } from "../vt";

const FIXTURE = fileURLToPath(new URL("../../../test/fixtures/site-data", import.meta.url));
const sequences = loadSiteData(FIXTURE).stable?.sequences ?? [];

const sequence = (id: string, family: string, partial: Partial<VtSequence> = {}): VtSequence => ({
  id,
  family,
  mnemonic: null,
  name: id,
  syntax: "",
  status: "done",
  summary: "s",
  description: null,
  example: null,
  concepts: [],
  references: [],
  gap: null,
  number: null,
  codes: null,
  ...partial,
});

const sources: VtSource[] = [
  { id: "ecma-48", title: "ECMA-48", kind: "specification", url: "https://example.org/ecma" },
  { id: "vt510", title: "VT510", kind: "specification", url: "https://vt100.net/vt510/" },
];

describe("groupByFamily", () => {
  it("keeps every sequence of the fixture, families in the fixed order", () => {
    const groups = groupByFamily(sequences);

    expect(groups.flatMap((group) => group.sequences)).toHaveLength(sequences.length);
    expect(groups.map((group) => group.family)).toEqual([
      "c0",
      "c1",
      "esc",
      "csi",
      "sgr",
      "ansi-mode",
      "dec-mode",
      "osc",
      "dcs",
      "apc",
    ]);
  });

  it("sorts ids naturally and puts unknown families last", () => {
    const groups = groupByFamily([
      sequence("sgr-10", "sgr"),
      sequence("zz-1", "zz"),
      sequence("sgr-2", "sgr"),
      sequence("c0-bel", "c0"),
    ]);
    expect(groups.map((group) => group.family)).toEqual(["c0", "sgr", "zz"]);
    expect(groups[1]?.sequences.map((s) => s.id)).toEqual(["sgr-2", "sgr-10"]);
    expect(familyLabel("zz")).toBe("ZZ");
  });
});

describe("statusCounts", () => {
  it("counts each status, totalling every sequence", () => {
    const counts = statusCounts(sequences);
    expect(counts.done + counts.partial + counts.stub + counts.missing).toBe(sequences.length);
    expect(statusCounts([sequence("a", "c0", { status: "stub" })])).toEqual({
      done: 0,
      partial: 0,
      stub: 1,
      missing: 0,
    });
  });
});

describe("sequenceTitle", () => {
  it("leads with the mnemonic when there is one", () => {
    expect(
      sequenceTitle(sequence("csi-cup", "csi", { mnemonic: "CUP", name: "Cursor Position" })),
    ).toBe("CUP: Cursor Position");
    expect(sequenceTitle(sequence("x", "csi", { name: "Plain" }))).toBe("Plain");
  });
});

describe("resolveReference", () => {
  const ref = (partial: Partial<{ page: string; section: string; anchor: string }>) => ({
    source: "ecma-48",
    page: null,
    section: null,
    anchor: null,
    ...partial,
  });

  it("links a section by the source's URL, naming the section", () => {
    expect(resolveReference(ref({ section: "8.3.21" }), sources)).toEqual({
      title: "ECMA-48",
      detail: "§8.3.21",
      href: "https://example.org/ecma",
    });
  });

  it("appends an anchor, encoding parentheses in the target only", () => {
    expect(resolveReference(ref({ anchor: "#state-(osc-94)" }), sources)).toEqual({
      title: "ECMA-48",
      detail: "#state-(osc-94)",
      href: "https://example.org/ecma#state-%28osc-94%29",
    });
  });

  it("joins a page to the source's URL", () => {
    expect(resolveReference({ ...ref({ page: "DA1.html" }), source: "vt510" }, sources)).toEqual({
      title: "VT510",
      detail: "DA1",
      href: "https://vt100.net/vt510/DA1.html",
    });
  });

  it("links the whole document when nothing narrows it, and refuses an unknown source", () => {
    expect(resolveReference(ref({}), sources)?.detail).toBeNull();
    expect(resolveReference({ ...ref({}), source: "nope" }, sources)).toBeNull();
  });
});
