const num = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) ? n : fallback;
};

/** Orders above this total (₹) need a second, separate confirmation. */
export const HIGH_VALUE_LIMIT = 2000;
export const CONFIRMATION_TTL_MS = num("CONFIRMATION_TTL_SECONDS", 600) * 1000;
export const MAX_QTY_PER_DISH = 50;

/** Delivery model: straight-line distance, stretched to approximate roads, at average city speed. */
export const ROAD_FACTOR = 1.3;
export const RIDER_KMPH = 25;

/** Seconds after placement at which the simulator reaches each status. Compressed so a demo finishes in minutes. */
const scale = num("SIM_TIME_SCALE", 1);
export const LIFECYCLE = [
  { status: "PLACED", at: 0 },
  { status: "ACCEPTED", at: 20 * scale },
  { status: "PREPARING", at: 75 * scale },
  { status: "OUT_FOR_DELIVERY", at: 135 * scale },
  { status: "DELIVERED", at: 210 * scale },
] as const;

/**
 * The dataset says `is_open: false` must not take orders and is authoritative by default.
 * Set ENFORCE_OPEN_HOURS=1 to also apply `open_hours` against the clock in India.
 */
export const enforceOpenHours = () => process.env.ENFORCE_OPEN_HOURS === "1";
