---
title: Raw HTML test page
description: A hand-written test page; freminal's published docs never contain raw HTML.
order: 999
---

This page is not freminal data. freminal's `site-data` refuses raw HTML in
published text, so its real pages cannot exercise the site's own guarantee
that raw HTML is shown and never run. The end-to-end suite renders this page
to check that guarantee.

Before <script>alert("fixture")</script> and <b onclick="x()">after</b>.

[A link that must not run](javascript:alert(1)).
