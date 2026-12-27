/**
 * Brand constants for places that cannot read CSS tokens (the canvas orb, the
 * web manifest). Everything else uses the semantic tokens in src/styles.css.
 */
export const BRAND = {
  name: "TRINITY ONE",
  promise: "One intelligence. Your entire life.",
  black: "#000000",
  graphite: "#161616",
  orange: "#FF6A00",
  white: "#F4F3EF",
  smoke: "#B3B3B3",
} as const;

export type RGB = readonly [number, number, number];
export const ORB = {
  core: [255, 106, 0] as RGB,
  hot: [255, 196, 140] as RGB,
  ember: [150, 46, 0] as RGB,
  ash: [120, 120, 120] as RGB,
  ashHot: [200, 200, 200] as RGB,
  ashEmber: [50, 50, 50] as RGB,
};

export const BREAKPOINTS = { sm: 640, md: 768, lg: 1024, xl: 1280 } as const;
export const MOTION = { fast: 150, base: 250, slow: 500 } as const;
