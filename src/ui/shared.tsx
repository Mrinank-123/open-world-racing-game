export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function Logo({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <linearGradient id="fc-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd166" />
          <stop offset="1" stopColor="#ff4d5e" />
        </linearGradient>
      </defs>
      <path d="M24 2 44 10v13c0 12-8 19.5-20 23C12 42.500 4 35 4 23V10Z" fill="#0b1020" stroke="url(#fc-sun)" strokeWidth="2.5" />
      <circle cx="24" cy="21" r="9" fill="url(#fc-sun)" />
      <path d="M13 22h22M14.500 25h19M17 28h14" stroke="#0b1020" strokeWidth="1.600" />
      <path d="M9 32c4-3 7-3 10 0s6 3 10 0 7-3 10 0" fill="none" stroke="#2ee6d6" strokeWidth="2.600" strokeLinecap="round" />
    </svg>
  );
}

export function Shield({ on, flash, index }: { on: boolean; flash: boolean; index: number }) {
  const color = !on ? "rgba(255,255,255,0.14)" : flash ? (index % 2 ? "#3b82ff" : "#ff3b4e") : "#ffb020";
  return (
    <svg viewBox="0 0 24 26" className={`h-7 w-6 sm:h-8 sm:w-7 ${on && flash ? (index % 2 ? "flash-b" : "flash-a") : ""}`} aria-hidden>
      <path d="M12 1 23 5v8c0 6.5-4.5 10-11 12C5.500 23 1 19.500 1 13V5Z" fill={color} />
      <path d="m12 7 1.6 3.4 3.7.4-2.8 2.5.8 3.7-3.3-1.9-3.3 1.9.8-3.7-2.8-2.5 3.7-.4Z" fill={on ? "#0b1020" : "rgba(255,255,255,0.18)"} />
    </svg>
  );
}
