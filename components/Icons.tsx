/** Thin line icons for the menu: one stroke weight, round caps, drawn in currentColor. */
type P = { size?: number };

function Svg({ size = 22, children }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const IconProfile = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 19.5c1.2-3.3 3.9-5 7-5s5.8 1.7 7 5" />
  </Svg>
);

export const IconSignIn = (p: P) => (
  <Svg {...p}>
    <path d="M14 4h3.5A1.5 1.5 0 0 1 19 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" />
    <path d="M4.5 12h10" />
    <path d="M11 8.5 14.5 12 11 15.5" />
  </Svg>
);

export const IconSignOut = (p: P) => (
  <Svg {...p}>
    <path d="M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10" />
    <path d="M9.5 12h10" />
    <path d="M16 8.5 19.5 12 16 15.5" />
  </Svg>
);

/** A podium: the leaderboard. */
export const IconBoard = (p: P) => (
  <Svg {...p}>
    <path d="M9 19.5V5.5h6v14" />
    <path d="M9 19.5H3.5v-8H9M15 19.5h5.5V14H15" />
  </Svg>
);

/** Two sliders: administration. */
export const IconAdmin = (p: P) => (
  <Svg {...p}>
    <path d="M4 7.5h9M18 7.5h2M4 16.5h2M11 16.5h9" />
    <circle cx="15.5" cy="7.5" r="2.5" />
    <circle cx="8.5" cy="16.5" r="2.5" />
  </Svg>
);
