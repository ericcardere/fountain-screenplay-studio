/**
 * The time a test allows, in milliseconds. The limits are set for the computer this is written on;
 * those GitHub lends (they set CI) are slower, and not always at the same speed: three times as long.
 */
export const allowed = (ms: number): number => (process.env['CI'] ? 3 * ms : ms);
