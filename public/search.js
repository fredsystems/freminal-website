// Site search: the second and last script on the site (see AGENTS.md). It is
// progressive enhancement over pages that work without it. Loaded as a module
// from every page by BaseLayout.astro; nginx.conf's CSP allows it, and the
// Pagefind files it imports, through `script-src 'self'`, and Pagefind's
// WebAssembly through 'wasm-unsafe-eval'.
//
// It un-hides the search box in the header (Search.astro), loads Pagefind
// (dist/pagefind/, written by `npm run build`) on first use, and lists the
// best matches under the box. It never sets inline styles (the CSP refuses
// them) and never inserts HTML: Pagefind's excerpts are parsed in an inert
// document and copied over as text and <mark> elements only.

const root = document.getElementById("site-search");

if (root !== null) {
  const input = root.querySelector("input");
  const results = root.querySelector("ol");
  const status = root.querySelector('[role="status"]');
  const MAX_RESULTS = 8;

  let pagefind = null;
  let timer = 0;
  let latest = 0;

  const load = async () => {
    pagefind ??= import("/pagefind/pagefind.js");
    return pagefind;
  };

  const clear = () => {
    results.replaceChildren();
    results.hidden = true;
    status.textContent = "";
  };

  /** Pagefind's excerpt (text with <mark> around matches) as safe DOM nodes. */
  const excerptNodes = (excerpt) => {
    const body = new DOMParser().parseFromString(excerpt, "text/html").body;
    return [...body.childNodes].map((node) => {
      if (node.nodeName === "MARK") {
        const mark = document.createElement("mark");
        mark.textContent = node.textContent;
        return mark;
      }
      return document.createTextNode(node.textContent ?? "");
    });
  };

  const message = (text) => {
    const item = document.createElement("li");
    item.className = "search__message";
    item.textContent = text;
    results.replaceChildren(item);
    results.hidden = false;
    status.textContent = text;
  };

  const run = async () => {
    const query = input.value.trim();
    const id = ++latest;
    if (query === "") {
      clear();
      return;
    }

    let found;
    try {
      const search = await (await load()).search(query);
      found = {
        total: search.results.length,
        pages: await Promise.all(search.results.slice(0, MAX_RESULTS).map((r) => r.data())),
      };
    } catch {
      if (id === latest) {
        message("Search is not available right now.");
      }
      return;
    }

    // A newer query was typed while this one ran.
    if (id !== latest) {
      return;
    }
    if (found.total === 0) {
      message(`No results for “${query}”.`);
      return;
    }

    results.replaceChildren(
      ...found.pages.map((page) => {
        const item = document.createElement("li");
        item.className = "search__result";

        const link = document.createElement("a");
        link.href = page.url;
        link.textContent = page.meta?.title ?? page.url;

        const excerpt = document.createElement("p");
        excerpt.className = "search__excerpt";
        excerpt.append(...excerptNodes(page.excerpt ?? ""));

        item.append(link, excerpt);
        return item;
      }),
    );
    results.hidden = false;
    const shown = Math.min(found.total, MAX_RESULTS);
    status.textContent =
      found.total > shown
        ? `${found.total} results, showing the first ${shown}.`
        : `${found.total} result${found.total === 1 ? "" : "s"}.`;
  };

  input.addEventListener("focus", () => void load().catch(() => undefined), { once: true });
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(run, 150);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      input.value = "";
      latest++;
      clear();
    }
  });

  root.hidden = false;
}
