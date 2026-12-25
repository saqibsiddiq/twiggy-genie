/** The mark printed on every food pack in India: green dot for veg, brown triangle for non-veg. */
export function VegMark({ type }: { type: string }) {
  const color = type === "veg" ? "#0f8a3c" : type === "egg" ? "#c98a00" : "#8a3b12";
  const label = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <svg role="img" aria-label={label} viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0">
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
    </svg>
  );
}

/** Line icons, all on a 24 by 24 grid. The button around one carries its name. */
const PATHS = {
  send: "M12 19.5V5M5.500 11.500 12 5l6.500 6.500", mic: "M12 3.500a3 3 0 0 0-3 3V11a3 3 0 0 0 6 0V6.500a3 3 0 0 0-3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21M9 21h6",
  close: "M6 6l12 12M18 6 6 18", tick: "m5 12.500 4.700 4.700L19.500 7", sound: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9.200a4 4 0 0 1 0 5.600M18 6.500a7.700 7.700 0 0 1 0 11",
  menu: "M4 5h16v14H4zM9.5 5v14", new: "M12 5v14M5 12h14", orders: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5", track: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  usual: "M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.300 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z", friends: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.4-3.600 3-5.500 6.500-5.500s6.100 1.900 6.500 5.500M18.500 8v6M15.500 11h6",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.6-4 3.500-6 7.500-6s6.900 2 7.500 6", apps: "M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM16.500 13.500v6M13.500 16.500h6", save: "M5 4h11l3 3v13H5zM8.500 4v5h6V4M8.500 20v-6h7v6", logout: "M14 4H5v16h9M10 12h10M16.500 8.500 20 12l-3.500 3.500",
  dabba: "M5 9.500h14M5 14.500h14M6 5.500h12a1 1 0 0 1 1 1V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6.500a1 1 0 0 1 1-1zM9.500 5.500V3.500h5v2",
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
);
