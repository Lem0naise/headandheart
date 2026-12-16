/**
 * Refined Segmented Dual-Arc Dial — Head & Heart rating visualization.
 *
 * The two glyph subcomponents below are the single place to swap in custom
 * brand icons later. They render inside the dial's 40×40 viewBox: Head sits in
 * the bottom-left opening, Heart in the bottom-right opening.
 */

interface GlyphProps {
  opacity?: number;
}

/** Custom geometric Head glyph (bottom-left of the 40×40 viewBox). */
export function HeadGlyph({ opacity = 1 }: GlyphProps) {
  return (
    <g opacity={opacity} aria-hidden="true">
      <path
        d="M13.2 33.4V37.4M16.1 33.4V37.4M13.2 35.4H16.1"
        fill="none"
        stroke="var(--hh-head)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </g>
  );
}

/** Custom Heart glyph (bottom-right of the 40×40 viewBox). */
export function HeartGlyph({ opacity = 1 }: GlyphProps) {
  return (
    <g opacity={opacity} aria-hidden="true">
      <path
        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        transform="translate(22.6 32.7) scale(0.23)"
        fill="var(--hh-heart)"
      />
    </g>
  );
}

export interface HeadHeartDialProps {
  head: number;
  heart: number;
  size?: number;
  highlightAxis?: "head" | "heart" | "both";
  className?: string;
}

const ARC_CX = 20;
const ARC_CY = 19.2;
const ARC_RADIUS = 14.8;
const ARC_STEP = 29;
const ARC_SPAN = 15;

function arcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const sweep = endDeg > startDeg ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

const HEAD_ARCS = Array.from({ length: 5 }, (_, i) => {
  const start = 216 + i * ARC_STEP;
  return arcPath(ARC_CX, ARC_CY, ARC_RADIUS, start, start + ARC_SPAN);
});

const HEART_ARCS = Array.from({ length: 5 }, (_, i) => {
  const start = 144 - i * ARC_STEP;
  return arcPath(ARC_CX, ARC_CY, ARC_RADIUS, start, start - ARC_SPAN);
});

function clampAxisValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(5, value));
}

export function HeadHeartDial({
  head,
  heart,
  size = 34,
  highlightAxis = "both",
  className,
}: HeadHeartDialProps) {
  const headValue = clampAxisValue(head);
  const heartValue = clampAxisValue(heart);
  const avg = ((headValue + heartValue) / 2).toFixed(1);
  const zero = headValue === 0 && heartValue === 0;

  const headDimmed = highlightAxis === "heart";
  const heartDimmed = highlightAxis === "head";
  const headOpacity = headDimmed ? 0.28 : 1;
  const heartOpacity = heartDimmed ? 0.28 : 1;
  const headStrokeWidth = highlightAxis === "head" ? 3.1 : 2.6;
  const heartStrokeWidth = highlightAxis === "heart" ? 3.1 : 2.6;

  const classes = ["hh-dial", className].filter(Boolean).join(" ");

  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label={`Head ${headValue} of 5, Heart ${heartValue} of 5, average ${avg}`}
    >
      <title>{`Head ${headValue}/5 · Heart ${heartValue}/5`}</title>
      {HEAD_ARCS.map((d, i) => (
        <path
          key={`head-${i}`}
          d={d}
          fill="none"
          stroke={i < headValue ? "var(--hh-head)" : "var(--hh-track)"}
          strokeWidth={headStrokeWidth}
          strokeLinecap="round"
          opacity={headOpacity}
        />
      ))}
      {HEART_ARCS.map((d, i) => (
        <path
          key={`heart-${i}`}
          d={d}
          fill="none"
          stroke={i < heartValue ? "var(--hh-heart)" : "var(--hh-track)"}
          strokeWidth={heartStrokeWidth}
          strokeLinecap="round"
          opacity={heartOpacity}
        />
      ))}
      <text
        x="20"
        y="22.8"
        textAnchor="middle"
        fontSize="11.2"
        fontWeight="700"
        fill={zero ? "var(--app-muted)" : "var(--app-text)"}
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {avg}
      </text>
      <HeadGlyph opacity={headOpacity} />
      <HeartGlyph opacity={heartOpacity} />
    </svg>
  );
}

export default HeadHeartDial;
