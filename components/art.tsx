export type Mood = "idle" | "thinking" | "listening" | "happy";

/** Genie's mark: a small enamel dabba. The steam moves while Genie works, and stands up like sound bars while it listens. */
export function GenieArt({ mood = "idle", className = "" }: { mood?: Mood; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g stroke="currentColor" strokeWidth="3.500" className={mood === "thinking" ? "steam" : undefined}>
        {mood === "listening" ? [16, 24, 32, 40, 48].map((x, i) => <path key={x} className="bar" style={{ animationDelay: `${i * 0.12}s` }} d={`M${x} ${[14, 9, 5, 9, 14][i]}v${[6, 16, 24, 16, 6][i]}`} />)
          : <><path d="M23 24c-5-6 5-9 0-16" /><path d="M32 24c-5-6 5-9 0-18" /><path d="M41 24c-5-6 5-9 0-16" /></>}
      </g>
      <path d="M12 36h40v8H12Z" fill={mood === "listening" ? "none" : "#fff"} stroke="currentColor" strokeWidth="3.500" /><path d="M12 47h40v6a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6Z" fill={mood === "listening" ? "none" : "#fff"} stroke="currentColor" strokeWidth="3.500" />
    </svg>
  );
}

export function Lid({ ajar }: { ajar: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 300 58" className={`lid ${ajar ? "ajar" : ""}`}>
      <defs><linearGradient id="lid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d02a68" /><stop offset="1" stopColor="#a50e46" /></linearGradient></defs>
      <path d="M120 22v-8a8 8 0 0 1 8-8h44a8 8 0 0 1 8 8v8" fill="none" stroke="#8f0d3c" strokeWidth="6" strokeLinecap="round" />
      <path d="M10 48C14 28 62 20 150 20s136 8 140 28Z" fill="url(#lid)" /><path d="M40 37c22-7 58-10 104-10" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="4" strokeLinecap="round" />
      <rect x="2" y="46" width="296" height="10" rx="5" fill="#8f0d3c" />
    </svg>
  );
}

/** The ride home. The scooter's place on the road comes from the order's real status. */
export function Ride({ at, cancelled }: { at: number; cancelled: boolean }) {
  const riding = at === 3 && !cancelled, home = at === 4;
  return (
    <svg aria-hidden viewBox="0 0 440 178" className="block w-full">
      <defs><linearGradient id="r-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbe9dc" /><stop offset="1" stopColor="#fdf6ee" /></linearGradient></defs>
      <rect width="440" height="178" fill="url(#r-sky)" />
      <circle cx="232" cy="66" r="30" fill="#f7c989" />
      <g fill="#fff" opacity=".85"><path className="cloud" d="M120 44a10 10 0 0 1 19-5 9 9 0 0 1 15 5 6 6 0 0 1 0 11h-32a6 6 0 0 1-2-11Z" /><path className="cloud slow" d="M286 34a8 8 0 0 1 15-4 7 7 0 0 1 12 4 5 5 0 0 1 0 9h-26a5 5 0 0 1-1-9Z" /></g>
      <path d="M96 140V88h26V70h22v28h20V62h12l8-12 8 12h12v40h24V84h30v24h18V74h34v66Z" fill="#ecd9cb" />
      {/* kitchen */}
      <path d="M0 40h88v104H0Z" fill="#b3124e" /><path d="M10 84h50v34H10Z" fill="#ffe2a0" />
      <path d="M0 58h96l8 20H0Z" fill="#fff" /><path d="M0 58h16v20H0ZM32 58h16l2 20H32ZM64 58h16l6 20H67Z" fill="#b3124e" />
      <path d="M18 118V98h14v20M38 118v-13h14v13" fill="#2a2421" />
      {(at === 1 || at === 2) && !cancelled && <g className="pulse" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"><path d="M22 40c-8-9 7-14 0-24M42 40c-8-9 7-14 0-24M62 40c-8-9 7-14 0-24" /></g>}
      {/* home */}
      <path d="M356 144V74l42-32 42 32v70Z" fill="#3f5f58" /><path d="m346 80 52-40 50 38" fill="none" stroke="#2a2421" strokeWidth="7" strokeLinecap="round" />
      <rect x="386" y="98" width="28" height="46" rx="3" fill={home ? "#ffe2a0" : "#2a2421"} /><rect x="422" y="92" width="18" height="18" fill={home ? "#ffe2a0" : "#2c4540"} />
      <rect y="143" width="440" height="35" fill="#4a4340" /><path className={riding ? "road" : undefined} d="M0 162h440" stroke="#f0a63a" strokeWidth="3" strokeDasharray="16 12" />
      <g className="scooter" style={{ transform: `translateX(${[84, 84, 84, 190, 276][Math.max(0, at)]}px)` }}>
        <g className={riding ? "riding" : undefined} opacity={cancelled ? 0.45 : 1}>
          <path d="M2 100h26v24H2Z" fill="#fff" stroke="#2a2421" strokeWidth="2.500" /><path d="M2 108h26M2 116h26" stroke="#2a2421" strokeWidth="2" /><path d="M1 100c1-8 27-8 28 0Z" fill="#b3124e" stroke="#2a2421" strokeWidth="2.500" /><path d="M11 92v-4h8v4" fill="none" stroke="#2a2421" strokeWidth="2.500" />
          <path d="M4 126h34l6 14h16l6-30h8l-3 34H22c-4-12-14-10-18-18Z" fill="#f0a63a" stroke="#2a2421" strokeWidth="2.500" strokeLinejoin="round" />
          <path d="M66 112 62 92h-8" fill="none" stroke="#2a2421" strokeWidth="4" strokeLinecap="round" />
          <path d="M32 126c-4-22 2-36 12-36 8 0 9 8 8 18l12 2" fill="#3f5f58" stroke="#2a2421" strokeWidth="2.500" strokeLinejoin="round" />
          <path d="M36 122h16l4 18" fill="none" stroke="#2a2421" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="45" cy="78" r="11" fill="#b3124e" stroke="#2a2421" strokeWidth="2.500" /><path d="M47 76h10v6h-9Z" fill="#fff" />
          {[18, 68].map((x) => <g key={x}><circle cx={x} cy="144" r="10" fill="#2a2421" /><circle cx={x} cy="144" r="4" fill="#d3dade" /></g>)}
        </g>
      </g>
    </svg>
  );
}

const PETALS = Array.from({ length: 26 }, (_, i) => ({ left: (i * 37) % 100, delay: (i % 9) * 0.09, drift: ((i * 53) % 80) - 40, spin: 200 + ((i * 71) % 400), color: ["#f0a63a", "#e8792f", "#b3124e"][i % 3] }));
/** Marigold petals, thrown once when an order goes through. */
export function Petals() {
  return <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">{PETALS.map((p, i) => <span key={i} className="petal absolute top-0 h-3 w-2.5 rounded-[60%_10%_60%_10%]" style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, "--drift": `${p.drift}px`, "--spin": `${p.spin}deg` } as React.CSSProperties} />)}</div>;
}
