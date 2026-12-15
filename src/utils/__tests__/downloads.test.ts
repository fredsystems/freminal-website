import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  formatSize,
  groupAssets,
  installDocsHref,
  releasePageUrl,
  sha256SumsUrl,
} from "../downloads";
import type { ChannelData } from "../site-data/load";
import type { Asset } from "../site-data/schemas";

const fixtureAssets = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../test/fixtures/site-data/stable/assets.json", import.meta.url)),
    "utf8",
  ),
) as Asset[];

const asset = (name: string): Asset => ({
  name,
  size: 1,
  sha256: "0".repeat(64),
  url: `https://example.org/${name}`,
});

describe("groupAssets", () => {
  it("lists every platform of a real release in the fixed order", () => {
    const groups = groupAssets(fixtureAssets);

    expect(groups.map((group) => group.label)).toEqual([
      "Linux (x86-64)",
      "Linux (ARM64)",
      "macOS (Apple silicon)",
      "Windows (x86-64)",
      "Other files",
    ]);
    expect(groups[0]?.files.map((file) => file.kind)).toEqual([
      "AppImage",
      "Debian package",
      "RPM package",
      "Binary",
    ]);
    expect(groups[2]?.files.map((file) => file.kind)).toEqual(["App bundle (zip)", "Binary"]);
    expect(groups[3]?.files.map((file) => file.kind)).toEqual(["Executable"]);
    expect(groups[4]?.files).toEqual([
      expect.objectContaining({ name: "freminal.ti", kind: "Terminfo source" }),
    ]);
  });

  it("loses no file: every asset appears exactly once", () => {
    const listed = groupAssets(fixtureAssets).flatMap((group) => group.files.map((f) => f.name));
    expect(listed.sort()).toEqual(fixtureAssets.map((a) => a.name).sort());
  });

  it("lists an unrecognised file under Other files rather than dropping it", () => {
    const groups = groupAssets([
      asset("freminal-1.0.0-linux-amd64.tar.gz"),
      asset("freminal-1.0.0-linux-amd64"),
      asset("notes.txt"),
    ]);

    expect(groups.map((group) => group.id)).toEqual(["linux-amd64", "other"]);
    expect(groups[1]?.files.map((file) => [file.name, file.kind])).toEqual([
      ["freminal-1.0.0-linux-amd64.tar.gz", "File"],
      ["notes.txt", "File"],
    ]);
  });

  it("omits platforms with no files, and returns nothing for no assets", () => {
    expect(groupAssets([asset("freminal-1.0.0-windows-amd64.exe")]).map((g) => g.id)).toEqual([
      "windows-amd64",
    ]);
    expect(groupAssets([])).toEqual([]);
  });
});

describe("formatSize", () => {
  it("uses powers of 1000 with one decimal above bytes", () => {
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(999)).toBe("999 B");
    expect(formatSize(1500)).toBe("1.5 kB");
    expect(formatSize(12_345_678)).toBe("12.3 MB");
    expect(formatSize(2_000_000_000_000)).toBe("2000.0 GB");
  });
});

describe("release URLs", () => {
  it("point at the tag's release page and its SHA256SUMS", () => {
    expect(releasePageUrl("v0.13.2")).toBe(
      "https://github.com/fredsystems/freminal/releases/tag/v0.13.2",
    );
    expect(sha256SumsUrl("nightly-20261214.2")).toBe(
      "https://github.com/fredsystems/freminal/releases/download/nightly-20261214.2/SHA256SUMS",
    );
  });
});

describe("installDocsHref", () => {
  const channel = (body: string | null, channelName: "stable" | "nightly" = "stable") =>
    ({
      channel: channelName,
      docs:
        body === null
          ? []
          : [{ slug: "install", title: "Install", description: "d", order: 0, body }],
    }) as unknown as ChannelData;

  it("links the install guide's Nix section when it has one", () => {
    expect(installDocsHref(channel("Intro.\n\n## Nix\n\nText."))).toEqual({
      href: "/docs/install/#nix",
      guide: true,
    });
    expect(installDocsHref(channel("### Nix", "nightly")).href).toBe("/nightly/docs/install/#nix");
  });

  it("links the guide without an anchor when no heading makes #nix", () => {
    expect(installDocsHref(channel("## Using Nix\n\nNix is mentioned."))).toEqual({
      href: "/docs/install/",
      guide: true,
    });
  });

  it("falls back to the docs index before there is an install guide", () => {
    expect(installDocsHref(channel(null))).toEqual({ href: "/docs", guide: false });
  });
});
