/**
 * freminal's published data, loaded once per build.
 *
 * Pages import `siteData` from here. It reads `freminal-data/` (the directory
 * the data sync writes and the Dockerfile copies), or the directory named by
 * `FREMINAL_DATA_DIR`: the end-to-end suite and local development set it to
 * `test/fixtures/site-data`. The image build sets nothing, so production
 * always renders the committed sync output.
 *
 * Loading validates every file; a bundle that does not match the schemas
 * throws here and fails the build. The logic lives in
 * `src/utils/site-data/` so it can be unit-tested.
 */

import { dataRoot, loadSiteData, type SiteData } from "../utils/site-data/load";

export const siteData: SiteData = loadSiteData(dataRoot(process.env, process.cwd()));
