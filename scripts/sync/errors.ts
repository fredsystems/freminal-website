/**
 * A refusal: the sync stopped because an input, a release or a bundle failed
 * a check. The message says which, for the workflow's error annotation.
 */
export class SyncError extends Error {
  override readonly name = "SyncError";
}
