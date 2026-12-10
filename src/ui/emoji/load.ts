// The emoji picker's loader. The picker (its code and its emoji data: names, keywords, categories)
// is its own chunk, fetched the first time a picker opens, so the page load and the UI's first
// open stay as they were. A failed load resolves to null (the caller keeps its ☺ and may try
// again later); nothing here throws.

/** Where a reaction was picked in the picker: a category's grid, the frequently used row, a search's results. */
export type PickFrom = 'picker' | 'frequent' | 'search';

export interface PickerOpenOptions {
  /** The ☺ it opens from: the picker is placed against it, and focus goes back to it on close. */
  anchor: HTMLElement;
  /** Where the picker is appended (inside pintiv's shadow root). */
  mount: HTMLElement;
  /** A phone: the picker is a bottom sheet over the thread rather than a popover. */
  phone: boolean;
  /** Whether the caller already gave this emoji (shown pressed). Optional. */
  isPicked?: (emoji: string) => boolean;
  /** An emoji was picked (the picker has already closed and recorded it in Frequently used). */
  onPick: (emoji: string, from: PickFrom) => void;
  /** The picker closed for any reason (after a pick too). */
  onClose?: () => void;
  /** `emojiSearched` with the count of results only (never the text), once a search settles. */
  emitSearched?: (count: number) => void;
  /**
   * Wraps the picker's listeners and callbacks so what they throw goes to pintiv's own handler (the
   * picker's chunk imports nothing, so the UI hands it in). Without it, what they throw is dropped.
   */
  guard?: PickerGuard;
}

/** A wrapper for the picker's listeners and callbacks: a throw is caught (and handled) inside. */
export type PickerGuard = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => R | undefined;

export interface PickerHandle {
  el: HTMLElement;
  /** Closes it (idempotent); `focusBack` returns focus to the anchor. */
  close(focusBack: boolean): void;
  isOpen(): boolean;
}

type PickerModule = { mountPicker: (o: PickerOpenOptions) => PickerHandle };

let loading: Promise<PickerModule | null> | null = null;

/** The picker's chunk, loaded once; a failure is forgotten, so a later open tries again. */
export function loadPicker(): Promise<PickerModule | null> {
  if (!loading) {
    loading = import('./picker.ts').then(
      (m) => m as PickerModule,
      () => {
        loading = null;
        return null;
      },
    );
  }
  return loading;
}

/** Opens the picker against `o.anchor`; null when its chunk couldn't load or opening failed. Never throws. */
export async function openEmojiPicker(o: PickerOpenOptions): Promise<PickerHandle | null> {
  try {
    const m = await loadPicker();
    if (!m) return null;
    // Opening failing is pintiv's own error (the chunk not loading is not): the guard, when given, has it.
    return (o.guard ? o.guard(m.mountPicker)(o) : m.mountPicker(o)) ?? null;
  } catch {
    return null;
  }
}
