// Icons built with createElementNS from constant data: no HTML string sinks, so pintiv's UI also
// draws under a Trusted Types CSP (`require-trusted-types-for 'script'`).

/** [width, height, viewBox, ...shapes]; a shape is [tag, attributes]. */
export type Icon = [number, number, string, ...[string, Record<string, string | number>][]];

const NS = 'http://www.w3.org/2000/svg';

/** One element in the SVG namespace with its attributes, set in their order. */
function make(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function svg(icon: Icon): SVGSVGElement {
  const [width, height, viewBox, ...shapes] = icon;
  const el = make('svg', { width, height, viewBox, 'aria-hidden': 'true', focusable: 'false' }) as SVGSVGElement;
  for (const [tag, attrs] of shapes) el.append(make(tag, attrs));
  return el;
}
