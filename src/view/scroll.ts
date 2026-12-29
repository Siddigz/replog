/**
 * How far to scroll so that a line shows, together with the one after it. `end` is where everything ends, and `room` is
 * how much shows at once, of which `header` stays at the top.
 */
export function scrollFor(
  { top, bottom, end, header, room }: { top: number; bottom: number; end: number; header: number; room: number },
): number {
  const next = Math.min(bottom + (bottom - top), end);
  return Math.max(0, Math.min(next - room, top - header));
}
