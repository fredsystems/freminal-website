import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The OpenGraph image link previews show. Social sites crop or letterbox
// anything that is not 1.91:1, and render transparency against their own
// background colour, so the image is a fixed 1200x630 with no alpha. Its
// dimensions are also declared in BaseLayout.astro (og:image:width/height);
// e2e/site.spec.ts checks those match.

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const png = readFileSync(fileURLToPath(new URL("../../../public/og-image.png", import.meta.url)));

/** The PNG's chunk types in order, from its structure (signature, then chunks). */
function chunkTypes(data: Buffer): string[] {
  const types: string[] = [];
  let offset = 8;
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset);
    types.push(data.toString("latin1", offset + 4, offset + 8));
    offset += 12 + length;
  }
  return types;
}

describe("public/og-image.png", () => {
  it("is a PNG", () => {
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });

  it("is 1200x630", () => {
    // IHDR is always the first chunk: width and height at bytes 16 and 20.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([OG_WIDTH, OG_HEIGHT]);
  });

  it("is opaque: no alpha channel and no transparency chunk", () => {
    // Colour types 4 and 6 carry alpha; tRNS adds transparency to the others.
    const colourType = png.readUInt8(25);
    expect([4, 6]).not.toContain(colourType);
    expect(chunkTypes(png)).not.toContain("tRNS");
  });
});
