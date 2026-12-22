import { describe, expect, it } from "vitest";
import {
  areaLabel,
  atomFeed,
  entryLinks,
  escapeXml,
  groupByKind,
  platformNote,
  releaseHtml,
  renderEntries,
} from "../changelog";
import type { ChangelogEntry } from "../site-data/schemas";

const entry = (kind: string, partial: Partial<ChangelogEntry> = {}): ChangelogEntry => ({
  kind,
  area: "terminal",
  summary: `${kind} thing`,
  details: null,
  migration: null,
  platforms: [],
  prs: [],
  issues: [],
  advisories: [],
  ...partial,
});

describe("groupByKind", () => {
  it("orders kinds as a release lists them, keeping entry order", () => {
    const groups = groupByKind([
      entry("fixed", { summary: "f1" }),
      entry("added"),
      entry("fixed", { summary: "f2" }),
      entry("security"),
      entry("zany"),
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Security", "Added", "Fixed", "Zany"]);
    expect(groups[2]?.entries.map((e) => e.summary)).toEqual(["f1", "f2"]);
  });
});

describe("entryLinks", () => {
  it("links pull requests, issues and advisories on GitHub", () => {
    expect(
      entryLinks(entry("fixed", { prs: [604], issues: [12], advisories: ["GHSA-2746-x3cj-58c7"] })),
    ).toEqual([
      { label: "PR #604", href: "https://github.com/fredsystems/freminal/pull/604" },
      { label: "issue #12", href: "https://github.com/fredsystems/freminal/issues/12" },
      {
        label: "GHSA-2746-x3cj-58c7",
        href: "https://github.com/fredsystems/freminal/security/advisories/GHSA-2746-x3cj-58c7",
      },
    ]);
  });
});

describe("platformNote", () => {
  it("names the platforms an entry is limited to", () => {
    expect(platformNote([])).toBeNull();
    expect(platformNote(["macos"])).toBe("macOS only");
    expect(platformNote(["linux", "macos", "windows"])).toBe("Linux, macOS and Windows only");
    expect(platformNote(["bsd"])).toBe("bsd only");
  });
});

describe("areaLabel", () => {
  it("names the areas whose slug does not read as words", () => {
    expect(areaLabel("cli")).toBe("CLI");
    expect(areaLabel("ui")).toBe("UI");
    expect(areaLabel("tabs-and-panes")).toBe("Tabs and panes");
    expect(areaLabel("shell-integration")).toBe("Shell integration");
  });

  it("capitalises any other area, hyphens as spaces", () => {
    expect(areaLabel("terminal")).toBe("Terminal");
    expect(areaLabel("some-new-area")).toBe("Some new area");
    // Not an inherited property of the label table.
    expect(areaLabel("constructor")).toBe("Constructor");
    expect(areaLabel("to-string")).toBe("To string");
  });
});

describe("atomFeed", () => {
  const feed = atomFeed({
    site: "https://freminal.com/",
    releases: [
      { version: "0.2.0", date: "2026-04-06", highlights: "", entries: [] },
      { version: "0.1.0", date: "2026-03-17", highlights: "", entries: [] },
    ],
    content: new Map([["0.2.0", '<p>Tabs & <a href="/docs">docs</a></p>']]),
  });

  it("is an Atom feed dated by the newest release", () => {
    expect(
      feed.startsWith(
        '<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://freminal.com/">',
      ),
    ).toBe(true);
    expect(feed).toContain("<updated>2026-04-06T00:00:00Z</updated>");
    expect(feed).toContain(
      '<link rel="self" type="application/atom+xml" href="https://freminal.com/changelog.xml"/>',
    );
  });

  it("has one entry per release, newest first, with escaped HTML content", () => {
    expect(feed.match(/<entry>/g)).toHaveLength(2);
    expect(feed.indexOf("freminal 0.2.0")).toBeLessThan(feed.indexOf("freminal 0.1.0"));
    expect(feed).toContain("<id>https://freminal.com/changelog/0.2.0</id>");
    expect(feed).toContain(
      '<content type="html">&lt;p&gt;Tabs &amp; &lt;a href=&quot;/docs&quot;&gt;docs&lt;/a&gt;&lt;/p&gt;</content>',
    );
  });

  it("is valid with no releases", () => {
    expect(atomFeed({ site: "https://x", releases: [], content: new Map() })).toContain(
      "<updated>1970-01-01T00:00:00Z</updated>",
    );
  });

  it("escapes every XML special character", () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;",
    );
  });
});

describe("releaseHtml", () => {
  it("drops the new-tab hints a feed reader would show as text", () => {
    const html = releaseHtml(
      '<p><a href="https://x.org" target="_blank" rel="noopener noreferrer">x <span class="visually-hidden">(opens in a new tab)</span></a></p>',
      [],
    );
    expect(html).toBe(
      '<p><a href="https://x.org" target="_blank" rel="noopener noreferrer">x</a></p>',
    );
  });
});

describe("renderEntries and releaseHtml", () => {
  it("render the Markdown of every entry and join a release for the feed", async () => {
    const groups = await renderEntries(
      [
        entry("fixed", {
          summary: "The `d=` key <b>works</b>.",
          details: "More **detail**.",
          migration: "Do this.",
          platforms: ["macos"],
          prs: [7],
        }),
      ],
      {},
      "v1-",
    );
    expect(groups[0]?.entries[0]).toEqual({
      area: "terminal",
      areaLabel: "Terminal",
      summary: "The <code>d=</code> key &#x3C;b>works&#x3C;/b>.",
      details: "<p>More <strong>detail</strong>.</p>",
      migration: "<p>Do this.</p>",
      platforms: "macOS only",
      links: [{ label: "PR #7", href: "https://github.com/fredsystems/freminal/pull/7" }],
    });

    expect(releaseHtml("<p>Hi</p>", groups)).toBe(
      '<p>Hi</p><h3>Fixed</h3><ul><li>The <code>d=</code> key &#x3C;b>works&#x3C;/b>. (terminal, macOS only) <a href="https://github.com/fredsystems/freminal/pull/7">PR #7</a><p>More <strong>detail</strong>.</p><p><strong>Migration:</strong></p><p>Do this.</p></li></ul>',
    );
  });
});
