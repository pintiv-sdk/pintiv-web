// Icons built with createElementNS from constant data: no HTML string sinks, so pintiv's UI also
// draws under a Trusted Types CSP (`require-trusted-types-for 'script'`).

/** [width, height, viewBox, ...shapes]; a shape is [tag, attributes]. */
export type Icon = [number, number, string, ...[string, Record<string, string | number>][]];

const NS = 'http://www.w3.org/2000/svg';

export function svg(icon: Icon): SVGSVGElement {
  const [w, h, viewBox, ...shapes] = icon;
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('width', String(w));
  el.setAttribute('height', String(h));
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  for (const [tag, attrs] of shapes) {
    const s = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, String(v));
    el.append(s);
  }
  return el;
}
