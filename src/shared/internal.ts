// Shared by the page-load part's page errors (src/core/page-errors.ts) and the UI's capture, in a
// module of its own so the npm build doesn't put the page-error recorder in the chunk the UI shares.

/** Marks a fetch init as pintiv's own (`{ [PINTIV_INTERNAL]: true }`), so it's never recorded. */
export const PINTIV_INTERNAL = 'pintivInternal';
