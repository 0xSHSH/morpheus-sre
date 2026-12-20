import React from "react";

const bell = (x: number) => Math.exp(-x * x);
function ridge(x: number, z: number) {
  const peak = (cx: number, cz: number, width: number, height: number) =>
    height *
    bell((x - cx + 32 * Math.sin(z * 0.07 + cx)) / width) *
    bell((z - cz) / 24);
  const h =
    peak(474, 39, 94, 151) +
    peak(290, 50, 77, 82) +
    peak(688, 61, 102, 124) +
    peak(122, 65, 120, 46);
  const ripple =
    0.95 +
    0.052 * Math.cos(x * 0.095 + z * 0.026) +
    0.022 * Math.sin(x * 0.25 + z * 0.25) +
    0.013 * Math.cos(0.49 * x - z * 0.35);
  return (
    116 +
    z * 1.52 -
    h * ripple +
    9 * Math.sin(x * 0.021 + z * 0.08) +
    5 * Math.cos(x * 0.048 - z * 0.045)
  );
}
const ranges = Array.from({ length: 96 }, (_, z) => {
  const path = Array.from(
    { length: 201 },
    (_, i) => i * 4 + "," + ridge(i * 4, z).toFixed(1),
  ).join(" ");
  return (
    <g key={z}>
      <polygon fill="#081c22" points={"0,285 " + path + " 800,285"} />
      <polyline
        points={path}
        stroke="url(#ridge)"
        strokeOpacity={0.26 + 0.7 * bell((z - 44) / 28)}
        fill="none"
        strokeWidth={z % 5 === 0 ? 1.3 : 0.65}
      />
    </g>
  );
});
export const Terrain = React.memo(function Terrain() {
  return (
    <svg
      className="terrain"
      viewBox="0 0 800 230"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="ridge">
          <stop stopColor="#237697" />
          <stop offset=".32" stopColor="#26afbb" />
          <stop offset=".58" stopColor="#78ffcf" />
          <stop offset=".84" stopColor="#2ac9bc" />
          <stop offset="1" stopColor="#3599d4" />
        </linearGradient>
        <pattern id="grid" width="34" height="34" patternUnits="userSpaceOnUse">
          <path
            d="M0 0H34V34"
            stroke="#96f8ea"
            strokeOpacity=".11"
            fill="none"
          />
          <circle r="1.1" fill="#bcfff6" opacity=".45" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      {ranges}
      {[
        [282, 50],
        [456, 39],
        [705, 61],
      ].map(([x, z], i) => (
        <g key={x} transform={`translate(${x} ${ridge(x, z)})`}>
          <path stroke="#a5ffe1" strokeDasharray="3 3" d="M0 -30V0" />
          <circle cy="-30" r="4" fill="#baffea" />
          <circle
            className="ping"
            style={{ animationDelay: -i + "s" }}
            cy="-30"
            r="11"
            stroke="#6bffd8"
            fill="#85ffdc22"
          />
        </g>
      ))}
    </svg>
  );
});
