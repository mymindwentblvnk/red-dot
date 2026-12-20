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
      strokeWidth={1.5}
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
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
  </Svg>
);

/** Arrow entering a door frame. */
export const IconSignIn = (p: P) => (
  <Svg {...p}>
    <path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14" />
    <path d="M4 12h9.5M10 8l4 4-4 4" />
  </Svg>
);

/** Arrow leaving a door frame. */
export const IconSignOut = (p: P) => (
  <Svg {...p}>
    <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10" />
    <path d="M10.5 12H20M16.5 8l3.5 4-3.5 4" />
  </Svg>
);

/** A podium: three separate bars, no shared edges. */
export const IconBoard = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="12" width="5" height="8" rx="1" />
    <rect x="9.5" y="4" width="5" height="16" rx="1" />
    <rect x="16" y="15" width="5" height="5" rx="1" />
  </Svg>
);

/** Two sliders: the lines stop at the knobs instead of running through them. */
export const IconAdmin = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h8.5M17.5 7H20" />
    <circle cx="15" cy="7" r="2.5" />
    <path d="M4 17h2.5M11.5 17H20" />
    <circle cx="9" cy="17" r="2.5" />
  </Svg>
);

/** Two people side by side, with a gap between them. */
export const IconFriends = (p: P) => (
  <Svg {...p}>
    <circle cx="8.5" cy="8.5" r="3" />
    <path d="M3 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <circle cx="17.5" cy="9" r="2.5" />
    <path d="M17 14.3c2.3.2 4 1.8 4 4.2" />
  </Svg>
);

/** A page with lines: the diagnostic log. */
export const IconLog = (p: P) => (
  <Svg {...p}>
    <rect x="5" y="3.5" width="14" height="17" rx="2" />
    <path d="M9 9h6M9 13h6M9 17h3" />
  </Svg>
);
