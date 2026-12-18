// The names the page-load part and the UI chunk share for unsent feedback kept in this browser
// (src/ui/outbox.ts): the IndexedDB database, and the localStorage hint the page-load part reads
// (cheaply, without IndexedDB) to know there's something to send. Names only the UI chunk uses
// (the lease) live in src/ui/outbox.ts: a name here is in the page-load part's bytes.

/** The IndexedDB database. */
export const OUTBOX_DB = 'pintiv-outbox';
/** localStorage: `{ "<projectKey>@<apiBase>": count }` of the items waiting. */
export const OUTBOX_HINT = 'pintiv.outbox';

export const hintKey = (projectKey: string, apiBase: string): string => `${projectKey}@${apiBase}`;
