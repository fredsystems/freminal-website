---
title: Getting started
description: "A hand-written test page: freminal has not published docs/ yet."
order: 1
---

This page is part of the website's test fixture. It exercises the Markdown
pipeline until freminal publishes its own `docs/` pages.

## Configuration

Settings live in `config.toml`; see the [configuration guide](configuration-guide.md#fonts).

```toml
[font]
# The size in points.
size = 12.0
ligatures = true
```

```bash
nix run github:fredsystems/freminal
```

| Platform | Path                             |
| -------- | -------------------------------- |
| Linux    | `~/.config/freminal/config.toml` |

## Raw HTML is shown, never run

Before <script>alert("fixture")</script> and <b onclick="x()">after</b>.

[A link that must not run](javascript:alert(1)) and
[the kitty specification](https://sw.kovidgoyal.net/kitty/).
