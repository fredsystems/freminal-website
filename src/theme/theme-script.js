// The site's only inline script. BaseLayout.astro inlines this file's exact text into
// <head>, and nginx.conf's Content-Security-Policy allows it by its SHA-256
// hash. Any edit to this file, even whitespace, changes the hash: update the
// `script-src` hash in nginx.conf in the same commit (see
// agent-docs/THEMING.md). src/utils/__tests__/csp.test.ts fails until you do.
//
// It runs before first paint, so a stored choice never flashes the other
// theme. With no stored choice ("auto") it sets nothing, and the CSS follows
// `prefers-color-scheme`. Then, once the document is parsed, it wires the
// toggle and un-hides it: without JavaScript the toggle stays hidden, because
// it could not work. It re-syncs when the page comes back from the
// back/forward cache and when another tab changes the choice.
(() => {
  const KEY = "freminal-theme";
  const root = document.documentElement;

  const read = () => {
    try {
      const value = localStorage.getItem(KEY);
      return value === "dark" || value === "light" ? value : "auto";
    } catch {
      return "auto";
    }
  };

  const apply = (choice) => {
    if (choice === "auto") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", choice);
    }
  };

  const store = (choice) => {
    try {
      if (choice === "auto") {
        localStorage.removeItem(KEY);
      } else {
        localStorage.setItem(KEY, choice);
      }
    } catch {
      // Storage blocked: the choice still applies to this page view.
    }
  };

  const radios = () => document.querySelectorAll('#theme-toggle input[name="theme"]');

  // Apply the stored choice and show it on the toggle.
  const sync = () => {
    const current = read();
    apply(current);
    for (const input of radios()) {
      input.checked = input.value === current;
    }
  };

  apply(read());

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("theme-toggle");
    if (toggle === null) {
      return;
    }

    sync();
    for (const input of radios()) {
      input.addEventListener("change", () => {
        apply(input.value);
        store(input.value);
      });
    }

    toggle.hidden = false;
  });

  // A page restored from the back/forward cache does not re-run this script,
  // so a choice made elsewhere in the meantime is re-read here.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      sync();
    }
  });

  // Another tab changed the choice: follow it. `key` is null when storage was
  // cleared, which also means "auto".
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) {
      sync();
    }
  });
})();
