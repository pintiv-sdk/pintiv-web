// pintiv turned off by the site (`isEnabled = false`): nothing goes to the network until it's on
// again. Every request the UI chunk makes (api.ts call(), submit.ts post(), the error reports)
// checks halted() before it starts, and one under way is aborted (haltSignal()). An aborted or
// refused-here send counts as no connection: what it carried stays saved (the outbox keeps it), and
// goes once pintiv is on again. The core only ever opens feedback, flushes the outbox or reports an
// error while pintiv is on, so each of those ways in clears the halt (resume()).

let ctrl = new AbortController();

/** True from halt() until the next resume(). */
export const halted = (): boolean => ctrl.signal.aborted;

/** Aborted by halt(): a request under way listens to it. */
export const haltSignal = (): AbortSignal => ctrl.signal;

/** Stops every request: those under way abort, new ones don't start. Never throws. */
export function halt(): void {
  try {
    ctrl.abort();
  } catch {
    // a page that broke AbortController: new requests still check halted()
  }
}

/** pintiv is on again: requests may go. Never throws. */
export function resume(): void {
  try {
    if (ctrl.signal.aborted) ctrl = new AbortController();
  } catch {
    // stays halted: nothing goes, which is the safe side
  }
}
