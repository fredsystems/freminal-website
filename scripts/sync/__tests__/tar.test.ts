import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { checkEntryPath, extractEntries, readTarGz } from "../tar.ts";
import { bundleEntries, type TestEntry, tar, tarGz } from "./tar-builder.ts";

const decoder = new TextDecoder();

describe("checkEntryPath", () => {
  it("accepts paths under site-data/ and drops a directory's trailing slash", () => {
    expect(checkEntryPath("site-data/", "directory")).toBe("site-data");
    expect(checkEntryPath("site-data/vt/", "directory")).toBe("site-data/vt");
    expect(checkEntryPath("site-data/vt/concepts/a.md", "file")).toBe("site-data/vt/concepts/a.md");
  });

  it.each([
    ["/etc/passwd", /absolute/],
    ["/site-data/x", /absolute/],
    ["site-data/../x", /\.\./],
    ["site-data/vt/../../x", /\.\./],
    ["../site-data/x", /\.\./],
    ["site-data/./x", /"\."/],
    ["site-data//x", /empty/],
    ["site-data\\x", /backslash/],
    ["site-data/x\0y", /NUL/],
    ["other/x", /outside site-data/],
    ["site-datax/y", /outside site-data/],
    ["", /empty/],
  ])("refuses %j", (path, message) => {
    expect(() => checkEntryPath(path, "file")).toThrow(message);
  });

  it.each([
    ["site-data/.gitattributes", /not a plain name/],
    ["site-data/docs/.hidden.md", /not a plain name/],
    ["site-data/.git/config", /not a plain name/],
    ["site-data/docs/caf\u00e9.md", /not a plain name/],
    ["site-data/docs/a b.md", /not a plain name/],
    ["site-data/docs/a:b.md", /not a plain name/],
  ])("refuses the name %j", (path, message) => {
    expect(() => checkEntryPath(path, "file")).toThrow(message);
  });

  it("accepts the names freminal's bundle uses", () => {
    for (const path of [
      "site-data/vt/concepts/osc-133-freminal.md",
      "site-data/vt/concepts/c0-in-sequences.md",
      "site-data/keybindings.json",
      "site-data/docs/shell_integration.md",
    ]) {
      expect(checkEntryPath(path, "file")).toBe(path);
    }
  });

  it("refuses a file named site-data itself", () => {
    expect(() => checkEntryPath("site-data", "file")).toThrow(/outside site-data/);
  });
});

describe("readTarGz", () => {
  it("reads a well-formed bundle's files and directories", () => {
    const entries = readTarGz(tarGz(bundleEntries("nightly", "nightly-20261215")));
    expect(entries.map((e) => [e.path, e.kind])).toEqual([
      ["site-data", "directory"],
      ["site-data/docs", "directory"],
      ["site-data/docs/install.md", "file"],
      ["site-data/manifest.json", "file"],
    ]);
    expect(decoder.decode(entries[2]?.data)).toBe("# Install\n");
  });

  it("reads a GNU long name, as the tar crate writes for paths over 100 bytes", () => {
    const longName = `site-data/docs/${"a".repeat(120)}.md`;
    const entries = readTarGz(
      tarGz([
        { name: "././@LongLink", type: "L", data: `${longName}\0` },
        { name: longName.slice(0, 99), data: "long" },
      ]),
    );
    expect(entries.map((e) => e.path)).toEqual([longName]);
  });

  it("reads a POSIX ustar prefix and a pax path", () => {
    const entries = readTarGz(
      tarGz([
        { name: "a.md", prefix: "site-data/docs", format: "ustar", data: "a" },
        { name: "PaxHeader", type: "x", data: "28 path=site-data/docs/b.md\n", format: "ustar" },
        { name: "ignored", format: "ustar", data: "b" },
      ]),
    );
    expect(entries.map((e) => e.path)).toEqual(["site-data/docs/a.md", "site-data/docs/b.md"]);
  });

  it("refuses a traversal entry", () => {
    expect(() => readTarGz(tarGz([{ name: "site-data/../../etc/cron.d/x", data: "x" }]))).toThrow(
      /\.\./,
    );
  });

  it("refuses a traversal hidden in a GNU long name", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "././@LongLink", type: "L", data: "site-data/../../x\0" },
          { name: "site-data/x", data: "x" },
        ]),
      ),
    ).toThrow(/\.\./);
  });

  it("refuses a symlink entry", () => {
    expect(() =>
      readTarGz(tarGz([{ name: "site-data/manifest.json", type: "2", linkname: "/etc/passwd" }])),
    ).toThrow(/symbolic link/);
  });

  it.each([
    ["1", /hard link/],
    ["3", /device/],
    ["4", /device/],
    ["6", /FIFO/],
    ["7", /unsupported/],
    ["K", /link/],
    ["g", /global pax/],
  ])("refuses an entry of type %s", (type, message) => {
    expect(() => readTarGz(tarGz([{ name: "site-data/x", type }]))).toThrow(message);
  });

  it("refuses a link path in a pax header", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "PaxHeader", type: "x", data: "22 linkpath=/etc/pass\n", format: "ustar" },
          { name: "site-data/x", format: "ustar" },
        ]),
      ),
    ).toThrow(/link/);
  });

  it("refuses a malformed pax header", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "PaxHeader", type: "x", data: "99 path=x\n", format: "ustar" },
          { name: "site-data/x", format: "ustar" },
        ]),
      ),
    ).toThrow(/pax/);
  });

  it("refuses a pax record without a key and value", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "PaxHeader", type: "x", data: "8 nokey\n", format: "ustar" },
          { name: "site-data/x", format: "ustar" },
        ]),
      ),
    ).toThrow(/pax/);
  });

  it("refuses a header whose size is not octal", () => {
    const raw = tar([{ name: "site-data/x", data: "x" }]);
    raw.set(new TextEncoder().encode("0000000000z"), 124);
    let sum = 0;
    raw.fill(0x20, 148, 156);
    for (const byte of raw.subarray(0, 512)) {
      sum += byte;
    }
    raw.set(new TextEncoder().encode(`${sum.toString(8).padStart(6, "0")}\0 `), 148);
    expect(() => readTarGz(new Uint8Array(gzipSync(raw)))).toThrow(/size field/);
  });

  it("refuses a duplicate entry", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "site-data/x", data: "1" },
          { name: "site-data/x", data: "2" },
        ]),
      ),
    ).toThrow(/more than once/);
  });

  it("refuses two paths that differ only in case", () => {
    expect(() =>
      readTarGz(
        tarGz([
          { name: "site-data/A.json", data: "1" },
          { name: "site-data/a.json", data: "2" },
        ]),
      ),
    ).toThrow(/differ only in case/);
    expect(() =>
      readTarGz(
        tarGz([
          { name: "site-data/Docs/", type: "5" },
          { name: "site-data/docs/x.md", data: "2" },
        ]),
      ),
    ).toThrow(/differ only in case/);
  });

  it("refuses a header with a bad checksum", () => {
    const raw = tar([{ name: "site-data/x", data: "x" }]);
    raw[0] = "t".charCodeAt(0);
    expect(() => readTarGz(new Uint8Array(gzipSync(raw)))).toThrow(/checksum/);
  });

  it("refuses an archive cut short", () => {
    const raw = tar([{ name: "site-data/x", data: "x".repeat(600) }]);
    expect(() => readTarGz(new Uint8Array(gzipSync(raw.slice(0, 1024))))).toThrow(/truncated/);
    expect(() => readTarGz(new Uint8Array(gzipSync(raw.slice(0, 300))))).toThrow(/truncated/);
  });

  it("refuses data that is not gzip, and an archive that inflates past the limit", () => {
    expect(() => readTarGz(new TextEncoder().encode("plain text"))).toThrow(/gzip/);
    const big: TestEntry[] = [{ name: "site-data/big", data: "x".repeat(4096) }];
    expect(() => readTarGz(tarGz(big), { maxBytes: 2048 })).toThrow(/gzip/);
  });

  it("refuses an empty archive", () => {
    expect(() => readTarGz(tarGz([]))).toThrow(/no entries/);
  });
});

describe("extractEntries", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes exactly the checked entries under the destination", () => {
    const dest = mkdtempSync(join(tmpdir(), "sync-extract-"));
    dirs.push(dest);
    const entries = readTarGz(
      tarGz([
        // A file before its directory's entry still extracts.
        { name: "site-data/vt/concepts/a.md", data: "concept" },
        ...bundleEntries("stable", "v0.13.2"),
      ]),
    );
    const root = extractEntries(entries, dest);
    expect(root).toBe(join(dest, "site-data"));
    expect(readdirSync(root).sort()).toEqual(["docs", "manifest.json", "vt"]);
    expect(readFileSync(join(root, "vt/concepts/a.md"), "utf8")).toBe("concept");
    expect(readFileSync(join(root, "docs/install.md"), "utf8")).toBe("# Install\n");
  });
});
