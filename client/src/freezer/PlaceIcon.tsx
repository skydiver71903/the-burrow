// THE DÉISE: where a thing lives, drawn: a snowflake for the freezer, a fridge, a jar for the pantry. Presentation
// only; the row's label says the place in words.
export function PlaceIcon({ place, className = 'fz-place-icon' }: { place: string; className?: string }) {
  return (
    <svg className={`${className} is-${place}`} viewBox="0 0 24 24" aria-hidden="true">
      {place === 'fridge' ? (
        <>
          <rect x="5" y="2.5" width="14" height="19" rx="2" />
          <path d="M5 9.5h14M8.5 5.5v2M8.5 12.5v3" />
        </>
      ) : place === 'pantry' ? (
        <>
          <path d="M8 3.5h8v3H8z" />
          <path d="M7 6.5h10a1 1 0 0 1 1 1V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V7.5a1 1 0 0 1 1-1z" />
          <path d="M9 12h6" />
        </>
      ) : (
        <>
          <path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5" />
          <path d="M9.6 4.2L12 6.4l2.4-2.2M9.6 19.8L12 17.6l2.4 2.2" />
        </>
      )}
    </svg>
  );
}
