// The check button of a daily challenge. Same encoding as the week strip and the
// widget: done is a FILLED disc with the mark knocked out, open is an outline.
// The outline carries the challenge colour faintly even at zero, so the row
// matches its dot on the week strip before anything is logged.
export function ChallengeRing({
  color,
  frac,
  done,
  size = 34,
}: {
  color: string;
  /** 0..1 of today's target */
  frac: number;
  done: boolean;
  size?: number;
}) {
  const c = size / 2;
  if (done) {
    const s = size / 24;
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={c} cy={c} r={c} fill={color} />
        <path
          d={`M${7.4 * s} ${12.4 * s}l${3.2 * s} ${3.2 * s} ${6.2 * s} -${6.6 * s}`}
          fill="none"
          stroke="var(--page)"
          strokeWidth={2.6 * s}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const stroke = Math.max(2.5, size * 0.1);
  const r = c - stroke / 2;
  const circ = 2 * Math.PI * r;
  const f = Math.min(1, Math.max(0, frac));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity={0.3} strokeWidth={stroke} />
      {f > 0 && (
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circ * f} ${circ}`}
          transform={`rotate(-90 ${c} ${c})`}
        />
      )}
    </svg>
  );
}
