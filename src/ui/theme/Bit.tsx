/** Bit, the mascot: a small chip with eyes, pin legs and an antenna LED. */
export function Bit({ mood = 'happy', size = 96 }: { mood?: 'happy' | 'cheer'; size?: number }) {
  const cheer = mood === 'cheer';
  return (
    <svg
      className={`bit ${mood}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
    >
      <line x1="50" y1="20" x2="50" y2="8" className="bit-stroke" strokeWidth="3" />
      <circle cx="50" cy="7" r="6" className="bit-led" />
      {[30, 43, 57, 70].map((x) => (
        <g key={x}>
          <rect x={x - 3} y="18" width="6" height="8" rx="1" className="bit-pin" />
          <rect x={x - 3} y="78" width="6" height="8" rx="1" className="bit-pin" />
        </g>
      ))}
      {cheer ? (
        <>
          <path d="M18 46 L6 26" className="bit-stroke" strokeWidth="4" strokeLinecap="round" />
          <path d="M82 46 L94 26" className="bit-stroke" strokeWidth="4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M18 54 L8 64" className="bit-stroke" strokeWidth="4" strokeLinecap="round" />
          <path d="M82 54 L92 64" className="bit-stroke" strokeWidth="4" strokeLinecap="round" />
        </>
      )}
      <rect x="18" y="24" width="64" height="56" rx="10" className="bit-body" />
      <circle cx="30" cy="34" r="3" className="bit-dot" />
      {cheer ? (
        <>
          <path d="M34 52 q6 -7 12 0" className="bit-eye-line" />
          <path d="M54 52 q6 -7 12 0" className="bit-eye-line" />
        </>
      ) : (
        <>
          <circle cx="40" cy="50" r="5" className="bit-eye" />
          <circle cx="60" cy="50" r="5" className="bit-eye" />
        </>
      )}
      <path d="M42 64 q8 7 16 0" className="bit-eye-line" />
    </svg>
  );
}
