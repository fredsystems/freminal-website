import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  DATA_DIR_ENV,
  dataRoot,
  loadChannel,
  loadSiteData,
  parseConcept,
  parseDoc,
  SiteDataError,
} from "../load";

const FIXTURE = fileURLToPath(new URL("../../../../test/fixtures/site-data", import.meta.url));

/**
 * Real `schema_version` 2 output: its nightly channel is a v2 bundle from
 * freminal, its stable channel the v1 fixture's (a symlink), as the site sees
 * the data between the first v2 nightly and the first v2 release.
 */
const FIXTURE_V2 = fileURLToPath(
  new URL("../../../../test/fixtures/site-data-v2", import.meta.url),
);

const scratch: string[] = [];

/** A writable copy of a fixture bundle, removed after the test. */
function copyOfFixture(fixture = FIXTURE): string {
  const dir = mkdtempSync(join(tmpdir(), "site-data-"));
  scratch.push(dir);
  cpSync(fixture, dir, { recursive: true, dereference: true });
  return dir;
}

/** Rewrites a JSON file of a channel through `edit`. */
function editJson(root: string, file: string, edit: (value: unknown) => unknown): void {
  const path = join(root, file);
  writeFileSync(path, JSON.stringify(edit(JSON.parse(readFileSync(path, "utf8")))));
}

afterEach(() => {
  for (const dir of scratch.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("dataRoot", () => {
  it("defaults to freminal-data under the working directory", () => {
    expect(dataRoot({}, "/site")).toBe("/site/freminal-data");
  });

  it("treats an empty variable as unset", () => {
    expect(dataRoot({ [DATA_DIR_ENV]: "" }, "/site")).toBe("/site/freminal-data");
  });

  it("follows FREMINAL_DATA_DIR, relative or absolute", () => {
    expect(dataRoot({ [DATA_DIR_ENV]: "test/fixtures/site-data" }, "/site")).toBe(
      "/site/test/fixtures/site-data",
    );
    expect(dataRoot({ [DATA_DIR_ENV]: "/data" }, "/site")).toBe("/data");
  });
});

describe("the fixture bundle", () => {
  const site = loadSiteData(FIXTURE);

  it("loads both channels", () => {
    expect(site.stable?.manifest.channel).toBe("stable");
    expect(site.nightly?.manifest.channel).toBe("nightly");
  });

  it("keeps nullable values as null", () => {
    const shell = site.stable?.config.sections
      .find((section) => section.key === "font")
      ?.options.find((option) => option.key === "family");
    expect(shell?.default).toBeNull();
  });

  it("reads assets.json for both channels, each with its own tag", () => {
    expect(site.stable?.assets?.length).toBeGreaterThan(0);
    expect(site.nightly?.assets?.[0]?.url).toContain(`/download/${site.nightly?.manifest.tag}/`);
  });

  it("treats a missing assets.json as no file list", () => {
    const root = copyOfFixture();
    rmSync(join(root, "nightly", "assets.json"));
    expect(loadChannel(root, "nightly")?.assets).toBeNull();
  });

  it("reads concept pages with their titles", () => {
    const concept = site.stable?.concepts.find((c) => c.slug === "osc-99");
    expect(concept?.title).toBe("Desktop notifications (OSC 99)");
    expect(concept?.body.startsWith("OSC 99 is")).toBe(true);
  });

  it("reads the docs pages in their order", () => {
    // freminal's pages, then the one hand-written test page (order 999; see
    // agent-docs/TESTING.md).
    expect(site.stable?.docs.map((doc) => doc.slug)).toEqual([
      "install",
      "configuration",
      "layouts",
      "shell-integration",
      "terminfo",
      "recording",
      "kitty-protocols",
      "raw-html-fixture",
    ]);
    expect(site.nightly?.docs.map((doc) => doc.slug)).toContain("install");
  });

  it("treats a bundle without docs/ as having no pages", () => {
    const root = copyOfFixture();
    rmSync(join(root, "stable", "docs"), { recursive: true });
    expect(loadChannel(root, "stable")?.docs).toEqual([]);
  });
});

describe("missing data", () => {
  it("is null for an absent root", () => {
    expect(loadSiteData("/nonexistent/freminal-data")).toEqual({ stable: null, nightly: null });
  });

  it("is null for an empty channel directory", () => {
    const root = copyOfFixture();
    rmSync(join(root, "stable"), { recursive: true });
    mkdirSync(join(root, "stable"));

    const site = loadSiteData(root);
    expect(site.stable).toBeNull();
    expect(site.nightly).not.toBeNull();
  });

  it("refuses a channel directory without its manifest", () => {
    const root = copyOfFixture();
    rmSync(join(root, "stable", "manifest.json"));
    expect(() => loadChannel(root, "stable")).toThrow(/manifest\.json: cannot be read/);
  });
});

describe("filesystem errors are not missing data", () => {
  // Only "no such file" means absent. Anything else (here a symlink loop, or
  // a path too long to look up) must fail the build rather than quietly
  // dropping a channel, the docs, the concept pages or the file list.
  const loop = (path: string): void => {
    rmSync(path, { recursive: true, force: true });
    symlinkSync(path, path);
  };

  it("for the data root", () => {
    const root = join(copyOfFixture(), "x".repeat(300));
    expect(() => loadSiteData(root)).toThrow(SiteDataError);
  });

  it("for a channel directory", () => {
    const root = copyOfFixture();
    loop(join(root, "stable"));
    expect(() => loadChannel(root, "stable")).toThrow(/stable: cannot be read/);
  });

  it("for the docs and the concept pages", () => {
    const root = copyOfFixture();
    loop(join(root, "stable", "docs"));
    expect(() => loadChannel(root, "stable")).toThrow(/docs: cannot be read/);

    const other = copyOfFixture();
    loop(join(other, "nightly", "vt", "concepts"));
    expect(() => loadChannel(other, "nightly")).toThrow(/concepts: cannot be read/);
  });

  it("for assets.json", () => {
    const root = copyOfFixture();
    loop(join(root, "stable", "assets.json"));
    expect(() => loadChannel(root, "stable")).toThrow(/assets\.json: cannot be read/);
  });
});

describe("invalid data fails loudly", () => {
  it("refuses a bundle of a schema version the site cannot read", () => {
    const root = copyOfFixture();
    editJson(root, "stable/manifest.json", (m) => ({ ...(m as object), schema_version: 3 }));
    expect(() => loadChannel(root, "stable")).toThrow(/manifest\.json: does not match/);
  });

  it("refuses a manifest for the other channel", () => {
    const root = copyOfFixture();
    editJson(root, "stable/manifest.json", (m) => ({ ...(m as object), channel: "nightly" }));
    expect(() => loadChannel(root, "stable")).toThrow(/is for the nightly channel/);
  });

  it("refuses a field the schema does not know", () => {
    const root = copyOfFixture();
    editJson(root, "stable/cli.json", (c) => ({ ...(c as object), internal_notes: "x" }));
    expect(() => loadChannel(root, "stable")).toThrow(/cli\.json: does not match/);
  });

  it("refuses a nullable key that is left out rather than null", () => {
    const root = copyOfFixture();
    editJson(root, "stable/manifest.json", (m) => {
      const { tag: _tag, ...rest } = m as Record<string, unknown>;
      return rest;
    });
    expect(() => loadChannel(root, "stable")).toThrow(/manifest\.json: does not match/);
  });

  it("refuses a colour that is not #rrggbb", () => {
    const root = copyOfFixture();
    editJson(root, "stable/themes.json", (themes) =>
      (themes as Array<Record<string, unknown>>).map((t, i) =>
        i === 0 ? { ...t, background: "red" } : t,
      ),
    );
    expect(() => loadChannel(root, "stable")).toThrow(/themes\.json/);
  });

  it("refuses a file that is not JSON", () => {
    const root = copyOfFixture();
    writeFileSync(join(root, "stable", "config.json"), "{");
    expect(() => loadChannel(root, "stable")).toThrow(/config\.json: is not valid JSON/);
  });

  it("refuses duplicate sequence ids", () => {
    const root = copyOfFixture();
    editJson(root, "stable/vt/sequences.json", (s) => {
      const list = s as unknown[];
      return [...list, list[0]];
    });
    expect(() => loadChannel(root, "stable")).toThrow(/lists the id .* more than once/);
  });

  it("refuses a sequence id the site uses for its own pages", () => {
    const root = copyOfFixture();
    editJson(root, "stable/vt/sequences.json", (s) =>
      (s as Array<{ id: string }>).map((sequence, i) =>
        i === 0 ? { ...sequence, id: "all" } : sequence,
      ),
    );
    expect(() => loadChannel(root, "stable")).toThrow(/uses the id "all"/);
  });

  it("refuses a reference to an unknown source", () => {
    const root = copyOfFixture();
    editJson(root, "stable/vt/sources.json", (s) =>
      (s as Array<{ id: string }>).filter((source) => source.id !== "ecma-48"),
    );
    expect(() => loadChannel(root, "stable")).toThrow(/cites unknown source "ecma-48"/);
  });

  it("refuses a link to a concept without a page", () => {
    const root = copyOfFixture();
    rmSync(join(root, "stable", "vt", "concepts", "osc-99.md"));
    expect(() => loadChannel(root, "stable")).toThrow(/missing concept "osc-99"/);
  });

  it("refuses something other than a Markdown page among the docs", () => {
    const root = copyOfFixture();
    writeFileSync(join(root, "stable", "docs", "notes.txt"), "x");
    expect(() => loadChannel(root, "stable")).toThrow(/notes\.txt: is not a Markdown page/);
  });
});

describe("config.json by schema version", () => {
  type Json = Record<string, unknown>;

  /** Rewrites the first option of the first section of a channel's config.json. */
  function editFirstOption(root: string, channel: string, edit: (option: Json) => Json): void {
    editJson(root, `${channel}/config.json`, (config) => {
      const { sections } = config as { sections: Array<{ options: Json[] }> };
      const [first, ...rest] = sections;
      const [option, ...others] = first?.options ?? [];
      return { sections: [{ ...first, options: [edit(option ?? {}), ...others] }, ...rest] };
    });
  }

  it("reads version 1 options without provenance", () => {
    const option = loadChannel(FIXTURE, "stable")?.config.sections[0]?.options[0];
    expect(option).toBeDefined();
    expect(option).not.toHaveProperty("since");
  });

  it("reads a real version 2 bundle, with each option's provenance", () => {
    const site = loadSiteData(FIXTURE_V2);
    expect(site.stable?.manifest.schema_version).toBe(1);
    expect(site.nightly?.manifest.schema_version).toBe(2);

    const sections = site.nightly?.config.sections ?? [];
    const font = sections.find((section) => section.key === "font");
    expect(font).toHaveProperty("home_manager", "programs.freminal.settings.font");
    expect(font?.options.find((option) => option.key === "family")).toMatchObject({
      since: "0.1.0",
      settings: [{ tab: "Font", group: null }],
      home_manager: "programs.freminal.settings.font.family",
    });
    // An option with several places in the Settings window, and one with no
    // Home Manager path.
    const bell = sections.find((section) => section.key === "bell");
    expect(bell?.options.find((option) => option.key === "on_command_finished")).toHaveProperty(
      "settings",
      [
        { tab: "Bell", group: null },
        { tab: "Notifications", group: "Bell" },
      ],
    );
    const logging = sections.find((section) => section.key === "logging");
    expect(logging?.options.find((option) => option.key === "write_to_file")).toMatchObject({
      settings: [],
      home_manager: null,
    });
  });

  it("picks the schema by the manifest's version, not by what fits", () => {
    // Version 1 options under a version 2 manifest lack the new fields.
    const v1 = copyOfFixture();
    editJson(v1, "stable/manifest.json", (m) => ({ ...(m as object), schema_version: 2 }));
    expect(() => loadChannel(v1, "stable")).toThrow(/config\.json: does not match/);

    // Version 2 options under a version 1 manifest carry unknown fields.
    const v2 = copyOfFixture(FIXTURE_V2);
    editJson(v2, "nightly/manifest.json", (m) => ({ ...(m as object), schema_version: 1 }));
    expect(() => loadChannel(v2, "nightly")).toThrow(/config\.json: does not match/);
  });

  it("refuses a field the version 2 schema does not know", () => {
    for (const edit of [
      (option: Json): Json => ({ ...option, internal_notes: "x" }),
      (option: Json): Json => ({ ...option, settings: [{ tab: "Font", group: null, row: 1 }] }),
    ]) {
      const root = copyOfFixture(FIXTURE_V2);
      editFirstOption(root, "nightly", edit);
      expect(() => loadChannel(root, "nightly")).toThrow(/config\.json: does not match/);
    }

    const root = copyOfFixture(FIXTURE_V2);
    editJson(root, "nightly/config.json", (config) => {
      const { sections } = config as { sections: Json[] };
      return { sections: sections.map((section) => ({ ...section, nix: "x" })) };
    });
    expect(() => loadChannel(root, "nightly")).toThrow(/config\.json: does not match/);
  });

  it("refuses a version 2 option without a new field, or with one left out rather than null", () => {
    for (const key of ["since", "settings", "home_manager"]) {
      const root = copyOfFixture(FIXTURE_V2);
      editFirstOption(root, "nightly", ({ [key]: _gone, ...rest }) => rest);
      expect(() => loadChannel(root, "nightly"), key).toThrow(/config\.json: does not match/);
    }
  });

  it("refuses a since that is not a plain X.Y.Z version", () => {
    for (const since of ["v0.1.0", "0.1", "0.13.4-beta.1", "", "0.1.0 "]) {
      const root = copyOfFixture(FIXTURE_V2);
      editFirstOption(root, "nightly", (option) => ({ ...option, since }));
      expect(() => loadChannel(root, "nightly"), since).toThrow(/expected a version X\.Y\.Z/);
    }
  });
});

describe("docs pages", () => {
  const page = (front: string, body = "Body text."): string => `---\n${front}\n---\n${body}\n`;

  it("reads the front matter and the body", () => {
    const doc = parseDoc(
      "docs/install.md",
      page('title: Installing freminal\ndescription: "Packages: deb, rpm"\norder: 1'),
    );
    expect(doc).toEqual({
      slug: "install",
      title: "Installing freminal",
      description: "Packages: deb, rpm",
      order: 1,
      body: "Body text.",
    });
  });

  it("are loaded sorted by order, then slug", () => {
    const root = copyOfFixture();
    const dir = join(root, "stable", "docs");
    rmSync(dir, { recursive: true });
    mkdirSync(dir);
    writeFileSync(join(dir, "zeta.md"), page("title: Z\ndescription: z\norder: 1"));
    writeFileSync(join(dir, "alpha.md"), page("title: A\ndescription: a\norder: 2"));
    writeFileSync(join(dir, "beta.md"), page("title: B\ndescription: b\norder: 1"));

    expect(loadChannel(root, "stable")?.docs.map((doc) => doc.slug)).toEqual([
      "beta",
      "zeta",
      "alpha",
    ]);
  });

  it("refuses a page without front matter", () => {
    expect(() => parseDoc("docs/a.md", "# Title\n")).toThrow(/does not start with front matter/);
  });

  it("refuses front matter that is not YAML", () => {
    expect(() => parseDoc("docs/a.md", page("title: [unclosed"))).toThrow(/not valid YAML/);
  });

  it("refuses a missing, an extra or a mistyped key", () => {
    expect(() => parseDoc("docs/a.md", page("title: A\norder: 1"))).toThrow(/invalid front matter/);
    expect(() =>
      parseDoc("docs/a.md", page("title: A\ndescription: a\norder: 1\nauthor: me")),
    ).toThrow(/invalid front matter/);
    expect(() => parseDoc("docs/a.md", page("title: A\ndescription: a\norder: first"))).toThrow(
      /invalid front matter/,
    );
  });

  it("allows a 200-character description and refuses 201, counting characters", () => {
    const long = (n: number): string => `"${"é".repeat(n)}"`;
    expect(parseDoc("docs/a.md", page(`title: A\ndescription: ${long(200)}\norder: 0`)).order).toBe(
      0,
    );
    expect(() =>
      parseDoc("docs/a.md", page(`title: A\ndescription: ${long(201)}\norder: 0`)),
    ).toThrow(/200 characters/);
  });

  it("refuses a slug the site reserves", () => {
    expect(() => parseDoc("docs/vt.md", page("title: A\ndescription: a\norder: 0"))).toThrow(
      /reserves/,
    );
  });

  it("refuses a file name that is not a slug", () => {
    expect(() => parseDoc("docs/Read_Me.md", page("title: A\ndescription: a\norder: 0"))).toThrow(
      /not a valid page slug/,
    );
  });
});

describe("concept pages", () => {
  it("take their title from the first level-one heading", () => {
    expect(parseConcept("vt/concepts/a.md", "# The title\n\nText.\n")).toEqual({
      slug: "a",
      title: "The title",
      body: "Text.",
    });
  });

  it("refuse a page without one", () => {
    expect(() => parseConcept("vt/concepts/a.md", "## Not it\n")).toThrow(/no `# ` heading/);
  });
});
