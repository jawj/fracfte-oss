/**
 * Human-readable description of an offered FTE reduction. Single source of truth
 * for both the server-rendered initial text and the live slider update — the
 * browser receives this exact function via `fteSentence.toString()`, so the two
 * can never drift.
 *
 * Keep this self-contained (only `Math` + the argument): its source is shipped
 * to the client verbatim, so it must not reference imports or outer variables.
 */
export const fteSentence = (f: number): string => {
  if (f === 0) return `I’m not offering a voluntary reduction in hours`;

  const fte = Math.round(f * 100) / 100;
  const days = Math.round(f * 500) / 100;
  return `I’m willing to reduce my hours by up to <strong>${fte}</strong> FTE, or <strong>${days}</strong> day${days === 1 ? '' : 's'} per week`;
};
