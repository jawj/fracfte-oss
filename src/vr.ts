/**
 * The 5-point voluntary-redundancy scale, shared by the offer form and the
 * dashboard. Values are ordinal scores (0, .25, .5, .75, 1), no longer treated
 * as probabilities — bucket index i maps to score i * 0.25.
 */
export const VR_OPTIONS = [
  { value: 0.0, label: 'Definitely won’t' },
  { value: 0.25, label: 'Probably won’t' },
  { value: 0.5, label: 'Might do' },
  { value: 0.75, label: 'Probably will' },
  { value: 1.0, label: 'Definitely will' },
] as const;

// the option whose score is closest to a stored value (robust to legacy values)
export const closestVrValue = (v: number): number =>
  VR_OPTIONS.reduce((best, o) =>
    Math.abs(o.value - v) < Math.abs(best.value - v) ? o : best,
  ).value;
