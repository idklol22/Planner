// Positions in the calendar's 390 x 90 viewBox. A full jump always spans one
// gap, independent of how many tasks are scheduled.
export const STRIDE = 100;
const ROOFS = [74, 67, 77, 70];
const STONES = [78, 73, 79, 75];

export function surfaceY(step: number, rooftop: boolean) {
  const heights = rooftop ? ROOFS : STONES;
  return heights[step % heights.length];
}

export function destination(previous: number, done: number, total: number, animate: boolean, lastCount = previous) {
  // Preserve consecutive taps even during flight. A bulk sync or an undo
  // should settle immediately instead of queuing stale jumps.
  const jumping = animate && done > previous && done >= lastCount && done - lastCount <= 1;
  const step = jumping ? previous + 1 : done;
  const finished = step > 0 && step === total;
  return { step, finished, jumping, first: finished ? step - 1 : step };
}

// The origin is the destination. Compress, follow a parabolic flight between
// the two surface heights, then absorb the landing before the camera moves.
export function jumpFrames(step: number, rooftop: boolean): Keyframe[] {
  const rise = surfaceY(step - 1, rooftop) - surfaceY(step, rooftop);
  const peak = rooftop ? 21 : 16;
  const flight = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const x = STRIDE * (t - 1);
    const y = rise * (1 - t) - peak * 4 * t * (1 - t);
    const angle = (2 * t - 1) * (rooftop ? 7 : 4);
    const stretch = Math.sin(t * Math.PI) * (rooftop ? .08 : -.035);
    return {
      offset: (.12 + .46 * t),
      transform: `translate(${x}px,${y}px) rotate(${angle}deg) scale(${1 + stretch},${1 - stretch})`,
    };
  });
  return [
    { offset: 0, transform: `translate(${-STRIDE}px,${rise}px)` },
    { offset: .085, transform: `translate(${-STRIDE}px,${rise}px) scale(1.07,.83)` },
    ...flight,
    { offset: .63, transform: "scale(1.08,.84)" },
    { offset: .7, transform: "scale(.98,1.03)" },
    { offset: .76, transform: "none" },
    { offset: 1, transform: "none" },
  ];
}
