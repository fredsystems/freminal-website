import type { APIRoute, GetStaticPaths } from "astro";
import { changelog } from "../data/changelog";
import { atomFeed, releaseHtml } from "../utils/changelog";

// The changelog's Atom feed at /changelog.xml. A dynamic route only so that it
// can be left out: with no released versions in the data (before the first
// data sync), there is nothing to syndicate and no feed is built.

export const getStaticPaths: GetStaticPaths = () =>
  changelog.released.length === 0 ? [] : [{ params: { feed: "changelog" } }];

export const GET: APIRoute = ({ site }) => {
  const content = new Map(
    changelog.released.map(({ release, highlights, groups }) => [
      release.version,
      releaseHtml(highlights, groups),
    ]),
  );

  return new Response(
    atomFeed({
      site: site?.href ?? "https://freminal.com/",
      releases: changelog.released.map(({ release }) => release),
      content,
    }),
    { headers: { "Content-Type": "application/atom+xml; charset=utf-8" } },
  );
};
