import { describe, expect, it } from "vitest";
import { checkPayloadHash, parseSha256Sums, sha256Hex, verifyBundleHash } from "../verify.ts";

const encoder = new TextEncoder();
const BUNDLE = encoder.encode("bundle bytes");
const BUNDLE_SHA = sha256Hex(BUNDLE);
const OTHER_SHA = "b".repeat(64);

describe("sha256Hex", () => {
  it("is the lowercase hex SHA-256", () => {
    expect(sha256Hex(encoder.encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("parseSha256Sums", () => {
  it("finds the bundle's line among the release's files", () => {
    const sums = [
      `${"1".repeat(64)}  freminal.deb`,
      `${BUNDLE_SHA}  site-data.tar.gz`,
      `${"2".repeat(64)} *freminal.exe`,
      "",
    ].join("\n");
    expect(parseSha256Sums(sums, "site-data.tar.gz")).toBe(BUNDLE_SHA);
    expect(parseSha256Sums(sums, "freminal.exe")).toBe("2".repeat(64));
  });

  it("refuses a file with no line for the bundle", () => {
    expect(() => parseSha256Sums(`${OTHER_SHA}  freminal.deb\n`, "site-data.tar.gz")).toThrow(
      /no line for site-data\.tar\.gz/,
    );
  });

  it("refuses two lines for the bundle", () => {
    const sums = `${BUNDLE_SHA}  site-data.tar.gz\n${OTHER_SHA}  site-data.tar.gz\n`;
    expect(() => parseSha256Sums(sums, "site-data.tar.gz")).toThrow(/more than one line/);
  });

  it("refuses a malformed line", () => {
    expect(() =>
      parseSha256Sums(`${BUNDLE_SHA.toUpperCase()}  site-data.tar.gz\n`, "site-data.tar.gz"),
    ).toThrow(/malformed/);
    expect(() => parseSha256Sums("not a checksum line\n", "site-data.tar.gz")).toThrow(/malformed/);
  });
});

describe("checkPayloadHash", () => {
  it("accepts a matching payload hash, or none", () => {
    expect(() => checkPayloadHash(BUNDLE_SHA, BUNDLE_SHA)).not.toThrow();
    expect(() => checkPayloadHash(BUNDLE_SHA, null)).not.toThrow();
  });

  it("refuses a payload hash that differs from SHA256SUMS", () => {
    expect(() => checkPayloadHash(BUNDLE_SHA, OTHER_SHA)).toThrow(
      /does not match the dispatch payload/,
    );
  });
});

describe("verifyBundleHash", () => {
  it("accepts a bundle matching SHA256SUMS, and the payload when there is one", () => {
    expect(() => verifyBundleHash(BUNDLE, BUNDLE_SHA, null)).not.toThrow();
    expect(() => verifyBundleHash(BUNDLE, BUNDLE_SHA, BUNDLE_SHA)).not.toThrow();
  });

  it("refuses a bundle whose hash differs from SHA256SUMS", () => {
    expect(() => verifyBundleHash(BUNDLE, OTHER_SHA, null)).toThrow(/does not match SHA256SUMS/);
  });

  it("refuses a bundle whose hash differs from the dispatch payload", () => {
    expect(() => verifyBundleHash(BUNDLE, BUNDLE_SHA, OTHER_SHA)).toThrow(
      /does not match the dispatch payload/,
    );
  });
});
