/** Where a row has to scroll to for a chip to be seen with some room beside it, or null if it already is. */
export function scrollToShow(
  { x, width }: { x: number; width: number }, { offset, room }: { offset: number; room: number }, margin: number,
): number | null {
  const start = Math.max(0, x - margin);
  const end = x + width + margin - room;
  if (offset > start) return start;
  return offset < end ? Math.min(start, end) : null;
}
