import type { APIRoute, GetStaticPaths } from "astro";
import { siteData } from "../../data/site-data";
import { latestRelease } from "../../utils/update-feed";

// The update feed at /v1/latest.json, from the stable data. A dynamic route
// only so that it can be left out: without stable data there is no release to
// offer, and freminal's update check then simply finds no update.

export const getStaticPaths: GetStaticPaths = () =>
  siteData.stable === null ? [] : [{ params: { file: "latest" } }];

export const GET: APIRoute = ({ site }) => {
  if (siteData.stable === null) {
    return new Response(null, { status: 404 });
  }
  const feed = latestRelease(siteData.stable, site?.href ?? "https://freminal.com/");
  return new Response(`${JSON.stringify(feed, null, 2)}\n`, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
};
