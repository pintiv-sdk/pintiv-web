// What a retry compares: the same key (and the same cached request) is reused only when exactly
// the same thing would be sent. The drawing is part of it, by value: a hide moved from one place to
// another must never resend the image burned with the old one.
import { capAnnotations, type AnnotationMark, type Rect } from './draw.ts';

/**
 * The drawn marks, fitted beside the dragged box (which buildMeta puts first): with a box they
 * get 63 marks and 1,998 points, long strokes thinned evenly, so meta's cap never cuts the tail.
 */
export function fitBesideBox(drawn: readonly AnnotationMark[], hasBox: boolean): AnnotationMark[] {
  if (!hasBox) return capAnnotations(drawn);
  const box: AnnotationMark = { kind: 'box', color: 'blue', points: [[0, 0], [1, 1]] };
  return capAnnotations([box, ...drawn]).slice(1);
}

export function sendContent(comment: string, withShot: boolean, marks: readonly AnnotationMark[], hides: readonly Rect[]): string {
  return JSON.stringify([comment, withShot, withShot ? marks : [], withShot ? hides : []]);
}
