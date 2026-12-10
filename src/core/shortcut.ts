// The keyboard shortcut ('alt+shift+f' by default): parsing, matching and its label.

export interface Shortcut {
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  /** `KeyboardEvent.code` for letters and digits (layout- and Option-proof), else the key. */
  code: string;
}

/** Parses 'alt+shift+f'; null when it has no key or an unknown modifier. */
export function parseShortcut(text: string): Shortcut | null {
  const parts = text.toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.pop();
  if (!key) return null;
  const s: Shortcut = { alt: false, shift: false, ctrl: false, meta: false, code: '' };
  for (const p of parts) {
    if (p === 'alt' || p === 'option') s.alt = true;
    else if (p === 'shift') s.shift = true;
    else if (p === 'ctrl' || p === 'control') s.ctrl = true;
    else if (p === 'meta' || p === 'cmd' || p === 'command') s.meta = true;
    else return null;
  }
  s.code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : key;
  return s;
}

export function matchShortcut(e: KeyboardEvent, s: Shortcut): boolean {
  if (e.altKey !== s.alt || e.shiftKey !== s.shift || e.ctrlKey !== s.ctrl || e.metaKey !== s.meta || e.repeat) return false;
  return s.code.length > 1 && /^(Key|Digit)/.test(s.code) ? e.code === s.code : e.key.toLowerCase() === s.code;
}

export const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** '⌥⇧F' on a Mac, 'Alt+Shift+F' elsewhere. */
export function shortcutLabel(s: Shortcut, mac = isMac()): string {
  const key = s.code.replace(/^(Key|Digit)/, '').toUpperCase();
  const mods = mac
    ? [s.ctrl && '⌃', s.alt && '⌥', s.shift && '⇧', s.meta && '⌘']
    : [s.ctrl && 'Ctrl', s.alt && 'Alt', s.shift && 'Shift', s.meta && 'Meta'];
  const used = mods.filter((m): m is string => !!m);
  return mac ? used.join('') + key : [...used, key].join('+');
}

/** For aria-keyshortcuts: 'Alt+Shift+F'. */
export function ariaShortcut(s: Shortcut): string {
  const key = s.code.replace(/^(Key|Digit)/, '').toUpperCase();
  return [s.ctrl && 'Control', s.alt && 'Alt', s.shift && 'Shift', s.meta && 'Meta', key].filter(Boolean).join('+');
}
