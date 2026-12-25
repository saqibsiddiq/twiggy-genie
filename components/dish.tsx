/** Food seen from above, drawn from the dish's name. The dataset has no photos, and a stock photo would show the wrong food. */
type Look = { kind: "curry" | "rice" | "noodles" | "dosa" | "rounds" | "bun" | "bread" | "salad" | "thali" | "fish" | "bars"; base: string; bits: string[]; n?: number; r?: number; swirl?: string; bowl?: string };
const HERB = "#4f8a3a", CREAM = "#fbf3e4", DARK = "#38312d";
const LOOKS: [RegExp, Look][] = [
  [/thali/i, { kind: "thali", base: "#d9dde0", bits: [] }],
  [/biryani/i, { kind: "rice", base: "#f0b44a", bits: ["#a9512a", "#fff2d2", HERB], bowl: DARK }],
  [/lemon rice/i, { kind: "rice", base: "#f7cf4d", bits: ["#c98a2b", HERB] }], [/schezwan/i, { kind: "rice", base: "#e0793a", bits: ["#c23a22", HERB, "#f3c27a"] }],
  [/egg fried rice/i, { kind: "rice", base: "#f3d9a0", bits: ["#f7c22f", HERB, "#e2773a"] }], [/jeera rice/i, { kind: "rice", base: "#f7efdf", bits: ["#8a6237", HERB] }],
  [/upma|khichdi/i, { kind: "rice", base: "#f1d79a", bits: ["#d9772f", HERB, "#7f5a30"] }], [/quinoa|sprouts|bhel/i, { kind: "salad", base: "#e3b768", bits: [HERB, "#d2452f", "#f4e3b5", "#7fae4d"] }],
  [/noodles/i, { kind: "noodles", base: "#e5a44c", bits: [HERB, "#d2452f", "#f0dcae"] }],
  [/dosa/i, { kind: "dosa", base: "#d98f3d", bits: ["#b5662a", CREAM, "#c4472b"] }],
  [/idli/i, { kind: "rounds", base: "#fdf9ef", bits: ["#c9692c"], n: 3, r: 14 }], [/medu vada/i, { kind: "rounds", base: "#c07a35", bits: ["#c9692c", "hole"], n: 3, r: 14 }],
  [/gulab/i, { kind: "rounds", base: "#8c3d1c", bits: ["#e4a552", "bowl"], n: 5, r: 10.5 }], [/rasmalai/i, { kind: "rounds", base: "#fbe9a9", bits: ["#fdf6e0", "bowl", "#7fa04a"], n: 4, r: 11.5 }],
  [/pani puri/i, { kind: "rounds", base: "#dda04e", bits: ["#6f8d3a", "fill"], n: 6, r: 9.5 }],
  [/pav bhaji/i, { kind: "bun", base: "#d98c3e", bits: ["#c7472a", "side"] }], [/vada pav|dabeli/i, { kind: "bun", base: "#d98c3e", bits: ["#b4552a"] }],
  [/paratha/i, { kind: "bread", base: "#e2b163", bits: ["#a96a2c"] }], [/roll/i, { kind: "bread", base: "#e6bb74", bits: ["#a9512a", "roll"] }],
  [/bhature/i, { kind: "bread", base: "#e4a950", bits: ["#7a3f1f", "side"] }],
  [/fish/i, { kind: "fish", base: "#d08031", bits: ["#a75a20"] }], [/brownie|chikki/i, { kind: "bars", base: "#5a3222", bits: ["#7d4a32"] }],
  [/salad|grilled/i, { kind: "salad", base: "#8fb95a", bits: ["#dd8a3c", "#d2452f", "#fbf3e4", "#5d8f3a"] }], [/custard/i, { kind: "curry", base: "#f8dc86", bits: ["#d8443c", "#7fae4d", "#f0953a"] }],
  [/dal/i, { kind: "curry", base: "#7d3a22", bits: ["#5e2817"], swirl: "#f1d9bd" }], [/butter/i, { kind: "curry", base: "#e2682c", bits: ["#f6dfb8", "#efc58f"], swirl: "#fbe3c4" }],
  [/kadai/i, { kind: "curry", base: "#bd4a22", bits: ["#f8ead0", "#5f9440", "#d8442c"] }], [/chilli paneer/i, { kind: "curry", base: "#a83219", bits: ["#f6dfb4", "#5f9440", "#dd4a2b"] }],
  [/prawn|crab/i, { kind: "curry", base: "#dd7a2d", bits: ["#f39a6b", "#e8613a"], swirl: "#f7cf9b" }], [/manchurian|kung/i, { kind: "curry", base: "#7c2f18", bits: ["#a84e24", "#8f3e1c", "#5f9440"] }],
  [/./, { kind: "curry", base: "#a8391d", bits: ["#7c2814", "#c4552b"] }],
];
/** Same picture every time: a small fixed sequence instead of Math.random, so server and browser agree. */
const spots = (n: number, radius: number, seed = 1) => Array.from({ length: n }, (_, i) => {
  const a = (i + seed) * 2.39996, d = radius * Math.sqrt((i + 0.5) / n);
  return { x: +(50 + d * Math.cos(a)).toFixed(1), y: +(50 + d * Math.sin(a)).toFixed(1), a: Math.round((i * 97 + seed * 40) % 180) };
});
const Leaf = ({ x, y, a }: { x: number; y: number; a: number }) => <path d="M0 0c3-4 7-3 8 0-2 3-6 3-8 0Z" fill={HERB} transform={`translate(${x} ${y}) rotate(${a})`} />;
const Katori = ({ x, y, r, c }: { x: number; y: number; r: number; c: string }) => <g><circle cx={x} cy={y} r={r} fill="#fff" stroke="#d7d1ca" /><circle cx={x} cy={y} r={r * 0.78} fill={c} /><path d={`M${x - r * 0.45} ${y - r * 0.2}q${r * 0.4} ${-r * 0.4} ${r * 0.8} 0`} fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.5" strokeLinecap="round" /></g>;

function Food({ l }: { l: Look }) {
  const bit = (i: number) => l.bits[i % l.bits.length]!;
  switch (l.kind) {
    case "curry": return <>
      <circle cx="50" cy="50" r="38" fill={l.base} /><circle cx="46" cy="45" r="28" fill="#fff" opacity=".07" />
      {l.swirl && <path d="M50 50c3-6 12-4 12 4s-12 14-21 8-9-23 4-29 29 0 32 14" fill="none" stroke={l.swirl} strokeWidth="2.600" strokeLinecap="round" opacity=".9" />}
      {spots(9, 27, 2).map((p, i) => <rect key={i} x="-6" y="-5" width="12" height="10" rx="3.500" fill={bit(i)} stroke="#000" strokeOpacity=".12" transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}
      {spots(5, 24, 5).map((p, i) => <Leaf key={i} {...p} />)}</>;
    case "rice": return <>
      <circle cx="50" cy="50" r="38" fill={l.base} />
      {spots(110, 36, 1).map((p, i) => <rect key={i} x="-3.200" y="-1" width="6.400" height="2" rx="1" fill={i % 4 ? "#fff" : "#7a3d10"} opacity={i % 4 ? 0.42 : 0.16} transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}
      {spots(13, 28, 3).map((p, i) => <rect key={i} x="-4" y="-3" width={i % 3 ? 6 : 10} height={i % 3 ? 5 : 8} rx="2.500" fill={bit(i)} transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}
      {spots(4, 18, 6).map((p, i) => <Leaf key={i} {...p} />)}</>;
    case "noodles": return <>
      <circle cx="50" cy="50" r="38" fill="#c98434" />
      {spots(24, 24, 1).map((p, i) => <path key={i} d="M-15 0q7-9 15 0t15 0" fill="none" stroke={i % 2 ? l.base : "#f1c477"} strokeWidth="3" strokeLinecap="round" transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}
      {spots(11, 27, 4).map((p, i) => <rect key={i} x="-5" y="-1.500" width="10" height="3" rx="1.500" fill={bit(i)} transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}</>;
    case "dosa": return <>
      <path d="M12 60C16 32 46 14 86 26c4 1 4 6 1 9C66 44 44 56 30 74c-6 8-20-2-18-14Z" fill={l.base} />
      <path d="M12 60C16 32 46 14 86 26 58 28 32 42 21 70c-6-2-10-5-9-10Z" fill="#f0b768" />
      <path d="M20 57c6-15 22-25 42-28M27 62c6-14 18-23 34-28" fill="none" stroke={bit(0)} strokeWidth="1.800" strokeLinecap="round" strokeDasharray="9 5" opacity=".45" />
      <Katori x={58} y={70} r={12} c={bit(1)} /><Katori x={80} y={54} r={10} c={bit(2)} /></>;
    case "rounds": {
      const bowl = l.bits[1] === "bowl", k = l.n!;
      return <>
        {bowl ? <circle cx="50" cy="50" r="38" fill={l.bits[0]} /> : <Katori x={50} y={50} r={k > 4 ? 12 : 11} c={l.bits[0]!} />}
        {Array.from({ length: k }, (_, i) => { const a = (i / k) * 6.283 - 1.57, d = bowl ? 20 : 25; const x = 50 + d * Math.cos(a), y = 50 + d * Math.sin(a); return <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}><circle r={l.r} cy="1.500" fill="#000" opacity=".12" /><circle r={l.r} fill={l.base} stroke="#6b4a2a" strokeOpacity=".22" /><circle r={l.r! * 0.55} cx={-l.r! * 0.25} cy={-l.r! * 0.28} fill="#fff" opacity=".22" />{l.bits[1] === "hole" && <circle r="4" fill="#f3eee7" />}{l.bits[1] === "fill" && <circle r="4.500" fill="#5f7d30" />}{l.bits[2] && <path d="M-4 0h5M-1 4h5" stroke={l.bits[2]} strokeWidth="2" strokeLinecap="round" />}</g>; })}</>;
    }
    case "bun": {
      const bun = (x: number, y: number, w: number) => <g transform={`translate(${x} ${y})`}><rect x={-w / 2} y={-w / 2 + 2} width={w} height={w} rx={w * 0.32} fill="#000" opacity=".12" /><rect x={-w / 2} y={-w / 2} width={w} height={w} rx={w * 0.32} fill={l.base} /><rect x={-w * 0.36} y={-w * 0.38} width={w * 0.55} height={w * 0.4} rx={w * 0.18} fill="#fff" opacity=".22" /></g>;
      return l.bits[1] ? <><Katori x={38} y={42} r={23} c={l.bits[0]!} /><rect x="33" y="36" width="11" height="9" rx="2.500" fill="#fbe08a" /><Leaf x={44} y={52} a={20} /><Leaf x={28} y={50} a={100} />{bun(69, 58, 25)}{bun(49, 76, 21)}</>
        : <><rect x="21" y="30" width="58" height="44" rx="17" fill={l.bits[0]} /><path d="M22 58q7 8 14 0t14 0 14 0 14 0" fill="none" stroke={HERB} strokeWidth="5" strokeLinecap="round" />{bun(50, 45, 50)}<Katori x={76} y={76} r={9} c="#5f8f3b" /></>;
    }
    case "bread": return l.bits[1] === "roll" ? <>{[0, 1].map((i) => <g key={i} transform={`rotate(-35 50 50) translate(0 ${i * 23 - 12})`}><rect x="18" y="40" width="64" height="19" rx="9" fill={l.base} /><path d="M30 40l8 19M46 40l8 19M62 40l8 19" stroke="#a96a2c" strokeWidth="2" opacity=".5" /><ellipse cx="80" cy="49.500" rx="5" ry="9" fill={l.bits[0]} /></g>)}</>
      : <><circle cx={l.bits[1] ? 42 : 50} cy={l.bits[1] ? 44 : 50} r={l.bits[1] ? 27 : 33} fill={l.base} />{spots(12, l.bits[1] ? 20 : 27, 2).map((p, i) => <ellipse key={i} cx={p.x - (l.bits[1] ? 8 : 0)} cy={p.y - (l.bits[1] ? 6 : 0)} rx="3.600" ry="2.400" fill={l.bits[1] ? "#c98a35" : l.bits[0]} opacity=".55" />)}{l.bits[1] ? <Katori x={70} y={68} r={17} c={l.bits[0]!} /> : <rect x="44" y="45" width="11" height="10" rx="2.500" fill="#fbe59a" />}</>;
    case "salad": return <><circle cx="50" cy="50" r="38" fill={l.base} />{spots(34, 34, 2).map((p, i) => i % 4 === 1 ? <circle key={i} cx={p.x} cy={p.y} r="5" fill={bit(i)} stroke="#fff" strokeOpacity=".35" /> : <ellipse key={i} rx="7" ry="4.200" fill={bit(i)} transform={`translate(${p.x} ${p.y}) rotate(${p.a})`} />)}</>;
    case "thali": return <><ellipse cx="50" cy="55" rx="17" ry="14" fill="#fbf6ea" />{spots(26, 13, 1).map((p, i) => <rect key={i} x="-2.500" y="-.8" width="5" height="1.600" rx=".8" fill="#d9c9a4" transform={`translate(${p.x} ${p.y + 5}) rotate(${p.a})`} />)}
      {[["#d9772f", 24, 40], ["#8a3a1f", 40, 24], ["#5f8f3b", 61, 24], ["#f4c94c", 77, 40]].map(([c, x, y]) => <Katori key={String(c)} x={Number(x)} y={Number(y)} r={10.500} c={String(c)} />)}<path d="M26 72a24 17 0 0 0 48 0Z" fill="#e2b163" /><path d="M36 77h5M50 80h6M61 76h4" stroke="#a96a2c" strokeWidth="2" strokeLinecap="round" /></>;
    case "fish": return <>{[0, 1].map((i) => <g key={i} transform={`translate(${i * 5 - 2} ${i * 25 - 12}) rotate(-12 50 50)`}><path d="M18 50c10-14 36-15 48-3l13-8c-2 7-2 15 0 22l-13-8c-12 12-38 11-48-3Z" fill={l.base} /><path d="M34 44l6 12M45 42l6 14M56 43l5 12" stroke={l.bits[0]} strokeWidth="2.500" strokeLinecap="round" /></g>)}<path d="M72 74a12 12 0 0 1 16-14Z" fill="#f5d94f" /></>;
    case "bars": return <>{[[24, 28, -6], [52, 32, 8], [36, 54, 3]].map(([x, y, a], i) => <g key={i} transform={`rotate(${a} 50 50)`}><rect x={x} y={y} width="25" height="22" rx="3" fill={l.base} /><rect x={x} y={y} width="25" height="17" rx="3" fill={l.bits[0]} />{[5, 12, 19].map((o) => <circle key={o} cx={x! + o} cy={y! + 5 + (o % 4) * 2} r="1.700" fill="#e9c58d" />)}</g>)}</>;
  }
}
/** A pale wash of the food's own colour, to sit behind its plate. */
export const tint = (name: string) => {
  const l = LOOKS.find(([re]) => re.test(name))![1];
  const c = l.kind === "thali" ? "#e59a2b" : /^#f[7-9a-f][ef]/.test(l.base) ? l.bits[0] : l.base; // white food takes its garnish's colour
  return `oklch(from ${c} 0.945 0.04 h)`; // same lightness for all, so dark gravies do not turn grey
};
export function Dish({ name, plate = false, className = "" }: { name: string; plate?: boolean; className?: string }) {
  const l = LOOKS.find(([re]) => re.test(name))![1];
  return (
    <svg aria-hidden viewBox={plate ? "0 0 100 100" : "6 6 88 88"} className={`shrink-0 ${className}`}>
      {plate && <circle cx="50" cy="52" r="47" fill="#1d1a18" opacity=".1" />}
      <circle cx="50" cy="50" r={plate ? 47 : 44} fill={l.kind === "thali" ? "#d5dade" : l.bowl ?? (plate ? "#fff" : "#e9e1d8")} /><circle cx="50" cy="50" r="41" fill={l.kind === "thali" ? "#eceff1" : l.bowl ? "#2a2421" : "#f5f1ec"} />
      <Food l={l} />
    </svg>
  );
}

const TABLE: [string, string][] = [["Veg Thali", "left-[-14%] top-[4%] w-[74%]"], ["Biryani", "right-[-16%] top-[-5%] w-[56%]"], ["Masala Dosa", "right-[-12%] top-[31%] w-[60%]"], ["Butter Paneer", "left-[-8%] top-[47%] w-[50%]"], ["Pani Puri", "right-[2%] bottom-[2%] w-[46%]"], ["Gulab Jamun", "left-[8%] bottom-[-7%] w-[42%]"]];
/** A table laid for friends: the first thing a visitor sees. */
export const Table = ({ className = "" }: { className?: string }) => <div aria-hidden className={`table-top relative overflow-hidden bg-rani ${className}`}>{TABLE.map(([n, at]) => <Dish key={n} name={n} plate className={`absolute ${at}`} />)}</div>;
