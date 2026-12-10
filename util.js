export function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (x) => x * x * (3 - 2 * x);
export const pulse = (beat) => (beat < 0 ? 0 : Math.exp(-(beat % 1) * 5));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
