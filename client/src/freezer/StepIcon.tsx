// THE DÉISE: the − and + drawn for the freezer's round buttons (round icon buttons draw an SVG, never a glyph).
export function StepIcon({ by }: { by: -1 | 1 }) {
  return (
    <svg className="fz-step-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={by < 0 ? 'M5 12h14' : 'M5 12h14M12 5v14'} />
    </svg>
  );
}
