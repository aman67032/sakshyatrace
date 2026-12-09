/**
 * Apple Designing Fluid Interfaces + Emil Kowalski motion tokens for SakshyaTrace.
 * - Critically damped springs (`bounce: 0`) by default for crisp operational UI.
 * - Gentle bounce (`0.18`) reserved exclusively for momentum/flick gestures.
 */

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export const APPLE_SPRING = {
  type: "spring" as const,
  bounce: 0,
  duration: 0.38,
};

export const APPLE_SPRING_FLICK = {
  type: "spring" as const,
  bounce: 0.18,
  duration: 0.36,
};

/**
 * Apple WWDC 2018 exponential momentum projection (px offset from release velocity).
 */
export function project(velocityPxPerSec: number, decelerationRate = 0.994): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive rubber-band boundary resistance when dragging past limits.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
