import * as React from "react";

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

const GLYPH_A_HEAD_PATH =
  "M 11.0 5.8 C 10.9 3.9, 7.8 3.6, 6.2 5.2 C 4.1 5.3, 2.5 7.3, 2.9 9.6 C 1.8 11.2, 2.2 14.3, 4.2 15.7 C 4.3 18.4, 7.0 20.1, 9.6 19.6 C 10.5 19.4, 11.0 18.6, 11.0 17.4 V 13.4 C 9.4 13.4, 8.5 12.5, 8.5 11.4 C 8.5 10.3, 9.4 9.5, 11.0 9.5 Z M 13.0 5.8 C 13.1 3.9, 16.2 3.6, 17.8 5.2 C 19.9 5.3, 21.5 7.3, 21.1 9.6 C 22.2 11.2, 21.8 14.3, 19.8 15.7 C 19.7 18.4, 17.0 20.1, 14.4 19.6 C 13.5 19.4, 13.0 18.6, 13.0 17.4 V 14.4 C 14.6 14.4, 15.5 13.5, 15.5 12.4 C 15.5 11.3, 14.6 10.5, 13.0 10.5 Z";

const GLYPH_A_HEART_PATH =
  "M 12 20.7 C 11.1 20.7, 3.1 15.5, 2.6 9.5 C 2.2 5.8, 5.1 3.6, 8.2 3.8 C 10.1 3.9, 11.4 5.0, 12 6.6 C 12.6 5.0, 13.9 3.9, 15.8 3.8 C 18.9 3.6, 21.8 5.8, 21.4 9.5 C 20.9 15.5, 12.9 20.7, 12 20.7 Z";

/** Custom 2-lobe organic Head glyph (bottom-left of the 40×40 viewBox). */
export function HeadGlyph({ opacity = 1 }: GlyphProps) {
  return (
    <g transform="translate(11.1, 30.8) scale(0.30)" opacity={opacity} aria-hidden="true">
      <path d={GLYPH_A_HEAD_PATH} fill="var(--hh-head)" />
    </g>
  );
}

/** Custom plump Heart glyph (bottom-right of the 40×40 viewBox). */
export function HeartGlyph({ opacity = 1 }: GlyphProps) {
  return (
    <g transform="translate(21.7, 30.8) scale(0.30)" opacity={opacity} aria-hidden="true">
      <path d={GLYPH_A_HEART_PATH} fill="var(--hh-heart)" />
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
const ARC_CY = 18.4;
const ARC_RADIUS = 14.4;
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
}: HeadHeartDialProps): React.JSX.Element {
  const headValue = clampAxisValue(head);
  const heartValue = clampAxisValue(heart);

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
      aria-label={`Head ${headValue} of 5, Heart ${heartValue} of 5`}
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
      <line
        x1="20" y1="13.4" x2="20" y2="23.4"
        stroke="var(--app-text)" strokeWidth="0.85" strokeLinecap="round"
        opacity="0.25" aria-hidden="true"
      />
      <g
        textAnchor="middle"
        fontFamily="var(--font-hand)"
        fontSize="14.5"
        fontWeight="400"
        strokeWidth="0.45"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        <text x="14.4" y="23.2" fill="var(--hh-head)" stroke="var(--hh-head)" opacity={headOpacity}>{headValue}</text>
        <text x="25.6" y="23.2" fill="var(--hh-heart)" stroke="var(--hh-heart)" opacity={heartOpacity}>{heartValue}</text>
      </g>
      <HeadGlyph opacity={headOpacity} />
      <HeartGlyph opacity={heartOpacity} />
    </svg>
  );
}

const EMBLEM_HEAD_ARCS_5 = Array.from({ length: 5 }, (_, i) => {
  const start = 204 + i * 29;
  return arcPath(20, 20, 15.6, start, start + 15);
});

const EMBLEM_HEART_ARCS_5 = Array.from({ length: 5 }, (_, i) => {
  const start = 156 - i * 29;
  return arcPath(20, 20, 15.6, start, start - 15);
});

const EMBLEM_HEAD_ARCS_3 = Array.from({ length: 3 }, (_, i) => {
  const start = 205 + i * 44;
  return arcPath(20, 20, 15.3, start, start + 28);
});

const EMBLEM_HEART_ARCS_3 = Array.from({ length: 3 }, (_, i) => {
  const start = 155 - i * 44;
  return arcPath(20, 20, 15.3, start, start - 28);
});

const EMBLEM_HEAD_CREST_PATH =
  "M 19.1 11.4 C 15.4 11.1, 13.0 12.6, 12.1 14.6 C 10.4 15.2, 9.8 17.5, 10.9 19.5 C 10.3 21.8, 12.6 25.4, 19.1 28.6 Z M 17.3 15.2 C 15.2 15.3, 14.0 16.5, 14.0 18.2 C 14.0 19.9, 15.3 21.0, 17.3 21.0 V 19.2 C 16.2 19.2, 15.7 18.7, 15.7 18.1 C 15.7 17.5, 16.2 17.0, 17.3 17.0 Z";

const EMBLEM_HEART_CREST_PATH =
  "M 20.9 14.1 C 21.8 11.9, 24.7 11.1, 27.1 12.6 C 29.4 14.1, 29.7 17.6, 27.9 20.8 C 26.2 23.8, 23.2 26.5, 20.9 28.6 Z";

export interface BrandEmblemProps {
  size?: number;
  optical16?: boolean;
  className?: string;
  ariaLabel?: string;
}

/** Option C Split Crest Union brand emblem. */
export function BrandEmblem({
  size = 28,
  optical16 = false,
  className,
  ariaLabel,
}: BrandEmblemProps) {
  const headArcs = optical16 ? EMBLEM_HEAD_ARCS_3 : EMBLEM_HEAD_ARCS_5;
  const heartArcs = optical16 ? EMBLEM_HEART_ARCS_3 : EMBLEM_HEART_ARCS_5;
  const strokeWidth = optical16 ? 4.2 : 2.8;
  const emblemClasses = ["hh-emblem", className].filter(Boolean).join(" ");
  const decorative = !ariaLabel;

  return (
    <svg
      className={emblemClasses}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role={decorative ? undefined : "img"}
      aria-label={ariaLabel}
      aria-hidden={decorative ? "true" : undefined}
    >
      {headArcs.map((d, i) => (
        <path
          key={`emblem-head-${i}`}
          d={d}
          fill="none"
          stroke="var(--hh-head)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      {heartArcs.map((d, i) => (
        <path
          key={`emblem-heart-${i}`}
          d={d}
          fill="none"
          stroke="var(--hh-heart)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      ))}
      <g transform={optical16 ? "translate(-2.4, -2.4) scale(1.12)" : undefined}>
        <path
          d={EMBLEM_HEAD_CREST_PATH}
          fill="var(--hh-head)"
          fillRule="evenodd"
        />
        <path d={EMBLEM_HEART_CREST_PATH} fill="var(--hh-heart)" />
      </g>
    </svg>
  );
}

export default HeadHeartDial;
