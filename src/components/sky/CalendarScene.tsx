import { useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "../../lib/motion";
import { destination, jumpFrames, STRIDE, surfaceY } from "./calendarJourney";

function Rooftops() {
  return <>
    <circle className="scene-sun" fill="#efbd85" cx="310" cy="37" r="26"/>
    <path fill="#fffdf7" d="M296 28q0-4 7-4q6-14 15 0q8 0 9 4zM184 44q0-4 5-4q4-9 11 0q7-1 7 4z"/>
    <path fill="none" stroke="#886e5e" strokeWidth="1.4" strokeLinecap="round" d="M191 13q5 0 6 4q2-6 7-6m7-7q4 0 5 3q2-4 5-4"/>
    <path fill="#e8ddcb" d="M-1600 90V82H45v-6h19v5h21v-3h17v5h19v-9h16v-5h14v8h14V59h19v11h17V53h17V42h10v25h9V48h13v26h112V28h17v9h11v53Z"/>
    <path fill="#c9b5a2" d="M-1600 90v-4H104v-5h23v4h15V74h15v8h17V69h15v6h8V55h16v11h11V53h21v25h91V56h21V45h22v12h11v33z"/>
    <g stroke="#fff2d8" strokeDasharray="3 3" strokeWidth="3"><path d="M201 61h10m16-2h15m-15 6h15m118-13h16m-16 6h16M178 75h9"/></g>
    <g stroke="#806c5c" strokeWidth="1.3" fill="none">
      <path d="M192 80V57m-6 4h13m-11 4h9m-5-4q11 5 20-8M212 70V49m-5 4h10"/>
      <path d="M362 74V30h22v41m-16-41v18m10-18v18" />
    </g>
    <path fill="#a58c75" d="M359 31V17Q373 4 387 17v14Z"/>
    <path fill="#796455" d="M356 17l17-9 17 9zM358 29h30v3h-30z"/>
    <path fill="#a18771" d="M132 90v-3h27V77l14-9 14 9h8v-9h20v8h12V62h19v22h92V63h19V48h29v42z"/>
    <path fill="#cebcad" d="M248 90V55h17v12h18v-8h21V48h12v-8h10v24h26v26Z" />
    <path d="M252 61h11m44-7h13m-13 6h13m-31 6h10m-10 6h10" stroke="#fff5dc" strokeWidth="3" strokeDasharray="3 3" />
  </>;
}

function Cat() {
  return (
    <g stroke="#4d3c33" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <g className="cat-tail">
        <path d="M-29-20Q-44-13-49-25" strokeWidth="9" />
      </g>
      <g fill="#eee1cb">
        <g transform="translate(-14 -15)"><path data-paw="32" d="M-5 0Q-7 17-2 15H5Q12 14 5 9L4 0Z" /></g>
        <g transform="translate(26 -17)"><path data-paw="-58" d="M-5 0Q-5 16 0 16H6Q12 15 5 10L4 0Z" /></g>
      </g>
      <path fill="#fff9ea" d="M-33-9C-30-29-22-46 5-43L11-54Q13-58 16-54L22-48Q25-48 30-47L37-52Q40-54 39-48L38-39Q47-25 31-18Q23-2 1-3Q-33 2-33-9Z" />
      {/* Coffee-coloured patches on the back, ear and cheek. */}
      <path fill="#4d3c33" stroke="none" d="M-28-26Q-19-45 5-43C-4-39-3-23-13-21Q-22-19-28-26ZM5-43L12-55L15-55L22-48L27-47C16-44 22-30 12-32Q4-34 5-43Z" />
      <path fill="#d99985" stroke="none" d="M32-45L37-49L36-42Z" />
      <g fill="#fff9ea">
        <g transform="translate(-23 -15)"><path data-paw="49" d="M-8 0Q-11 15-5 15H5Q12 14 6 10L3 9L4 4" /></g>
        <g transform="translate(17 -16)"><g className="cat-wave"><path data-paw="-42" d="M-5 2Q-6 16 0 16H7Q13 14 7 10L5 9L5 4" /></g></g>
      </g>
      <g className="cat-eyes" strokeWidth="3.2">
        <path d="M22-38v.8m12 .2v.8" />
      </g>
      <path className="cat-smile" d="M19-37q3-5 6 0m6 1q3-5 6 0" strokeWidth="2.3" />
      <path d="M27-34h3l-1.5 1.6Z" fill="#4d3c33" strokeWidth="1" />
      <path d="M28.5-32.4q-1 3-3.4 1m3.4-1q1 3 3.4 1M10-29l7 .4m-6 4 6-1.4m20-3 7-.5m-8 3 6 1.6" strokeWidth="1.2" />
      <path d="M21-29h1m12-.5h1" stroke="#efb599" strokeWidth="3.2" />
    </g>
  );
}

function Garden() {
  return <>
    <circle className="scene-sun" cx="313" cy="35" r="23" fill="#f5dca7"/>
    <path fill="#fffef9" d="M324 30q0-4 7-4q6-14 15 0q8 0 9 4zM205 40q0-4 5-4q4-9 11 0q7-1 7 4z"/>
    <path stroke="#8a946d" fill="none" strokeWidth="1.6" strokeLinecap="round" d="M190 13q5-1 7 4q2-6 7-6m7-5q3-1 5 3q2-4 5-4"/>
    <path fill="#efeedc" d="M-1600 90V78H0Q52 63 94 75T210 59Q267 19 304 46Q340 49 390 23V90H0Z"/>
    <path fill="#dce3c9" d="M-1600 90V85H0Q62 65 115 81Q160 86 189 66T291 62Q339 30 390 54V90H0Z"/>
    <path fill="#bacaa6" d="M0 90Q68 75 111 85Q184 61 236 74Q274 85 327 65Q372 40 390 48V90Z"/>
    <path fill="#8ea887" d="M85 90Q178 85 206 79Q234 73 263 76Q308 83 344 70T390 69V90Z"/>
    {[[131,81,.56],[195,71,.8],[66,81,.5]].map(([x,y,s],i)=>
      <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
        <path d="M0 0V16" stroke="#486c51" strokeWidth="1.6"/>
        <path d="M0 15q-9-1-9-8q9 1 9 8q2-10 10-10q-1 8-10 10" fill="#688560"/>
        {[0,72,144,216,288].map(a=><ellipse key={a} transform={`rotate(${a})`} cy="-4" rx="3" ry="4" fill={i%2?"#fffdf1":"#e8a28a"}/>)}
        <circle r="2.8" fill="#ffc259"/>
      </g>)}
    <path fill="#9fcfc3" d="M152 90Q183 80 218 77Q253 75 275 69Q298 62 333 68Q367 71 390 62V90Z" />
    <path d="M174 88h18m64-4h30m2-12h15m-10 12h6m67-10h24m-29 11h19" stroke="#e2f2d8" strokeWidth="1.8" strokeLinecap="round" />
  </>;
}

function Leaves() {
  return (
    <g className="sprout-leaves">
      <path d="M0 1Q0-4-3-8" />
      <path fill="#a5b17e" d="M-2-5C-18-2-20-16-10-13Q-5-12-2-5ZM-2-5C0-18 17-21 10-11Q7-6-2-5Z" />
      <path d="M-10-10L-2-5L6-12" strokeWidth=".9" opacity=".55" />
    </g>
  );
}

function GentleFace() {
  return (
    <>
      <g fill="#eaa58d" opacity=".58" stroke="none">
        <ellipse cx="-13" cy="5" rx="4.3" ry="3.2" />
        <ellipse cx="13" cy="5" rx="4.3" ry="3.2" />
      </g>
      <path d="M-12-2q3.5 5 7 0m10 0q3.5 5 7 0M-3 4q3 3.5 6 0" strokeWidth="1.9" />
    </>
  );
}

function Sprouts() {
  return (
    <g stroke="#59563e" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <g className="sprout-left">
        <g transform="translate(-22 -55) rotate(-8)"><Leaves /></g>
        <path fill="#fffaea" d="M-51-1Q-53-12-46-26C-42-47-34-55-22-55C-7-55 1-43 3-25Q12-10 7 0Q-18 4-51-1Z" />
        <g transform="translate(-19 -35) rotate(-6)"><GentleFace /></g>
      </g>
      <g className="sprout-right">
        <g className="sprout-friend" transform="translate(26 -44) rotate(14) scale(.89)"><Leaves /></g>
        <path fill="#b4bf90" d="M1 0Q-5-5 1-22C4-38 11-45 24-44Q42-43 46-23Q54-8 52 0Q29 4 1 0Z" />
        <g transform="translate(22 -25) rotate(9) scale(.91)"><GentleFace /></g>
        <path d="M38-6q-5 1-5 7" />
      </g>

      <g className="sprout-heart">
        <path fill="#e89a85" stroke="#995946" d="M-12-1C-42-15-22-33-12-21C-1-34 15-16-12-1Z" />
        <path d="M-16-15v.4m9-.4v.4" strokeWidth="2.3" />
        <path d="M-14-12q2.5 3 5 0" strokeWidth="1.25" />
      </g>
      <path fill="#fffaea" d="M-32-18Q-30-15-24-15C-13-15-14-3-28-4" />
      <path fill="#b4bf90" d="M7-14C5-4-4-4-4-10" />
      <path fill="#e99d86" stroke="none" d="M4-52C-11-61-1-69 4-63C10-70 19-61 4-52Z" />
    </g>
  );
}

function Platform({ step, rooftop }: { step: number; rooftop: boolean }) {
  const variant = step % 3;
  if (rooftop) {
    return (
      <g>
        <rect x="-36" y="1" width="72" height="26" fill={["#7d6252", "#69534a", "#936f56"][variant]} />
        <path d="M-35 5h70" stroke="#b59477" strokeWidth="2" />
        <path d="M-30 11h60m-60 8h60" stroke="#ffdfaa" strokeWidth="4" strokeDasharray={["6 5", "4 4", "8 5"][variant]} />
        <rect x="-40" width="80" height="3.5" rx="1.5" fill="#503f38" />
      </g>
    );
  }
  return (
    <g>
      <ellipse cx="0" cy="7" rx="45" ry="5" fill="#699e92" />
      <path d="M-40 0Q-44 9-33 10H33Q43 9 40 0Z" fill="#a39177" />
      <ellipse rx="40" ry="5.5" fill="#f2e6c9" stroke="#948369" strokeWidth="1.25" />
      <path d="M-30 10l6 1m43-1 11-1" stroke="#f2f7dd" strokeWidth="1.6" strokeLinecap="round" />
      <g transform={`translate(${variant === 1 ? -36 : 36} -3)`}>
        <path d="M0 3Q-10 2-10-4Q-3-5 0 3Q1-6 8-6Q8 2 0 3Z" fill="#5d845a" />
        <path d="M-3-7h6m-3-3v6" stroke={variant === 2 ? "#f8a58e" : "#fff9e4"} strokeWidth="4.5" strokeLinecap="round" />
        <circle cy="-7" r="1.8" fill="#f5bc58" />
      </g>
    </g>
  );
}

function Treat({ rooftop }: { rooftop: boolean }) {
  return rooftop ? (
    <g stroke="#915733" strokeWidth="1.3" strokeLinejoin="round" fill="#fac161">
      <path d="M-6 0Q3-12 11 0Q3 11-6 0L-11 5V-5Z" />
      <circle cx="6" cy="-1" r="1.3" stroke="none" fill="#694b31" />
      <path d="M0-4l2 3m-5-1 2 3" stroke="#cf813e" />
    </g>
  ) : (
    <path d="M0 8C-19-4-6-14 0-6C6-14 19-4 0 8Z" stroke="#b66152" strokeWidth="1.3" fill="#f7a28b" />
  );
}

function Greeting({ rooftop, petting }: { rooftop: boolean; petting: boolean }) {
  return (
    <g className="scene-greeting">
      {[-1, 1].map(side => (
        <g key={side} transform={`translate(${side * 36} ${side < 0 ? -42 : -51}) scale(${side < 0 ? .72 : .94})`}>
          <g className={side < 0 ? "hello-left" : "hello-right"}>
            {petting ? <Treat rooftop={false} /> : rooftop ? (
              <path fill="#f9bd50" stroke="#b76d2c" strokeWidth="1.3" d="M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10Z" />
            ) : (
              <>
                {[0, 72, 144, 216, 288].map(a =>
                  <ellipse key={a} transform={`rotate(${a})`} cy="-5" rx="3.4" ry="5" fill="#ec9986" />)}
                <circle r="3.5" fill="#ffdf88" />
              </>
            )}
          </g>
        </g>
      ))}
    </g>
  );
}

const START = 51; // Inside the 198-unit strip to the right of the calendar controls.

export function CalendarScene({ style, date, done, total, thumbnail }: {
  style: "sprout" | "rooftop"; date: string; done: number; total: number; thumbnail?: boolean;
}) {
  const reduced = useReducedMotion();
  const rooftop = style === "rooftop";
  const [greeting, setGreeting] = useState<{ id: number; kind?: "pet" | "forward" | "back" }>({ id: 0 });
  const lastDate = useRef(date);
  const pet = () => setGreeting(prev => ({ id: prev.id + 1, kind: "pet" }));
  useLayoutEffect(() => {
    if (thumbnail || lastDate.current === date) return;
    const kind = date > lastDate.current ? "forward" : "back";
    lastDate.current = date;
    setGreeting(prev => ({ id: prev.id + 1, kind }));
  }, [date, thumbnail]);

  const [landed, setLanded] = useState({ date, done });
  const lastCount = useRef(done);
  useLayoutEffect(() => { lastCount.current = done; }, [done]);
  const { step, finished, jumping, first } = destination(
    landed.done, done, total, !thumbnail && !reduced && landed.date === date, lastCount.current,
  );
  useLayoutEffect(() => {
    if (!greeting.kind) return;
    const timer = window.setTimeout(() => setGreeting({ id: greeting.id }), 880);
    return () => window.clearTimeout(timer);
  }, [greeting]);

  const camera = useRef<SVGGElement>(null);
  const companion = useRef<SVGGElement>(null);
  const shadow = useRef<SVGEllipseElement>(null);
  const pickup = useRef<SVGGElement>(null);
  const burst = useRef<SVGGElement>(null);

  useLayoutEffect(() => {
    const pet = companion.current;
    if (!jumping || !pet?.animate) {
      if (landed.date !== date || landed.done !== step) setLanded({ date, done: step });
      return;
    }
    // Keep the landing solid by moving the ground and companion in the same
    // camera group. All endpoints match the static SVG when playback stops.
    const takeoff = `translate(${-STRIDE}px,${surfaceY(step - 1, rooftop) - surfaceY(step, rooftop)}px)`;
    const timing: KeyframeAnimationOptions = { duration: 940, fill: "both" };
    const leap = pet.animate(jumpFrames(step, rooftop), timing);
    const paws = Array.from(pet.querySelectorAll<SVGPathElement>("[data-paw]"), (paw) =>
      paw.animate([
        { offset: .09, transform: "none" },
        { offset: .26, transform: `rotate(${paw.dataset.paw}deg)` },
        { offset: .43, transform: `rotate(${paw.dataset.paw}deg)` },
        { offset: .57, transform: "none" },
      ], timing),
    );
    const animations = [
      leap, ...paws,
      !finished && camera.current?.animate([
        { offset: 0, transform: `translateX(${STRIDE}px)` },
        { offset: .68, transform: `translateX(${STRIDE}px)`, easing: "ease-in-out" },
        { transform: "none" },
      ], timing),
      shadow.current?.animate([
        { transform: takeoff, opacity: .35 },
        { offset: .15, transform: takeoff, opacity: 0 },
        { offset: .48, transform: "none", opacity: 0 },
        { offset: .59, opacity: .35 },
        { opacity: .35 },
      ], timing),
      pickup.current?.animate([
        { opacity: 1 }, { offset: .33, opacity: 1 }, { offset: .43, opacity: 0 }, { opacity: 0 },
      ], timing),
      burst.current?.animate([
        { opacity: 0 }, { offset: .42, transform: "scale(.4)", opacity: 0 },
        { offset: .51, transform: "scale(.85)", opacity: 1 },
        { offset: .72, transform: "scale(1.3)", opacity: 0 }, { opacity: 0 },
      ], timing),
    ];
    leap.onfinish = () => setLanded({ date, done: step });
    return () => {
      leap.onfinish = null;
      for (const animation of animations) if (animation) animation.cancel();
    };
  }, [date, finished, jumping, landed, rooftop, step]);

  const x = START + (step - first) * STRIDE;
  const y = surfaceY(step, rooftop);
  return (
    <svg aria-hidden={thumbnail || undefined} viewBox={thumbnail ? "180 0 210 90" : "0 0 390 90"} preserveAspectRatio="xMaxYMax meet" className="calendar-scene" fill="none">
      {rooftop ? <Rooftops /> : <Garden />}
      <svg x="192" width="198" height="90" overflow="hidden">
        <g ref={camera}>
          {[first - 1, first, first + 1].map((index) => index >= 0 && (
            <g key={index} transform={`translate(${START + (index - first) * STRIDE} ${surfaceY(index, rooftop)})`}>
              <Platform step={index} rooftop={rooftop} />
              {index > step && total > 0 && <g transform="translate(0 -23)"><Treat rooftop={rooftop} /></g>}
            </g>
          ))}
          <g data-step={step} data-finished={finished} transform={`translate(${x} ${y})`}>
            {jumping && <g transform="translate(0 -23)"><g ref={pickup}><Treat rooftop={rooftop} /></g></g>}
            <ellipse ref={shadow} rx="32" ry="2.1" fill={rooftop ? "#53392c" : "#766440"} opacity=".35" />
            <g ref={companion} className="scene-traveller">
              <g transform={rooftop ? "scale(.82)" : "scale(.74)"}>
                <g className={rooftop ? "cat-arrival" : "sprout-arrival"}>
                  <g key={greeting.id} data-hello={greeting.kind} className="companion-pose">
                    {rooftop ? <Cat /> : <Sprouts />}
                  </g>
                </g>
              </g>
              {greeting.kind && (
                <Greeting key={greeting.id} rooftop={rooftop} petting={greeting.kind === "pet"} />
              )}
              {!thumbnail && (
                <rect className="companion-hit" role="button" tabIndex={0}
                  aria-label={rooftop ? "Pet the cat" : "Hug the sprouts"}
                  x="-47" y="-67" width="94" height="87" rx="15"
                  onClick={pet}
                  onKeyDown={event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (!event.repeat) pet();
                  }}
                />
              )}
            </g>
            {jumping && (
              <g transform="translate(0 -28)">
                <g ref={burst} opacity="0" stroke={rooftop ? "#d88b33" : "#df8271"} strokeWidth="2.3" strokeLinecap="round">
                  <path d="M-32-13l-6-3m6 15-7 1m65-18 5-5m1 16 6-2M-15-27l-3-6" />
                </g>
              </g>
            )}
            {finished && !jumping && (
              <g transform="translate(-38 -49) scale(.8)">
                {rooftop ? <Treat rooftop={false} /> : (
                  <path d="M0-11 Q1-1 10 0 Q1 1 0 11 Q-1 1-10 0 Q-1-1 0-11Z" fill="#e5a446" />
                )}
              </g>
            )}
          </g>
        </g>
      </svg>
    </svg>
  );
}
