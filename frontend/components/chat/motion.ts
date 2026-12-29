"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Quick start, soft landing. */
const glide = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Goes slightly too far and settles back. */
const spring = "cubic-bezier(0.34, 1.45, 0.64, 1)";

const prefersStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A small turn, like a key in a lock. Runs whenever `cause` changes to a new value. */
export function useKeyTurn(element: RefObject<HTMLElement | null>, cause?: string) {
  const previous = useRef(cause);
  useLayoutEffect(() => {
    if (cause === previous.current) return;
    previous.current = cause;
    if (cause === undefined || prefersStill()) return;
    element.current?.animate(
      {
        transform: [
          "rotate(0)",
          "rotate(-14deg) scale(1.06)",
          "rotate(7deg) scale(1.04)",
          "rotate(0)",
        ],
      },
      { duration: 520, easing: "ease-in-out" },
    );
  }, [element, cause]);
}

/**
 * Knocks twice, like someone at the door, for every `newest` that wasn't there before.
 * When the newest one is answered, an older one takes its place without knocking.
 */
export function useKnock(element: RefObject<HTMLElement | null>, newest?: string) {
  const heard = useRef("");
  useLayoutEffect(() => {
    // Ids sort by time, so a later one is always greater.
    if (newest === undefined || newest <= heard.current) return;
    heard.current = newest;
    if (prefersStill()) return;
    const back = { transform: "none", easing: "ease-in" };
    const hit = { transform: "translateX(7px) rotate(9deg)", easing: "ease-out" };
    element.current?.animate(
      [
        back,
        { ...hit, offset: 0.16 },
        { ...back, offset: 0.36 },
        { ...hit, offset: 0.52 },
        { transform: "translateX(-2px) rotate(-3deg)", offset: 0.78, easing: "ease-out" },
        { transform: "none" },
      ],
      { duration: 620, delay: 180 },
    );
  }, [element, newest]);
}

/** The arrow leaves through the top of the button, and the next one comes up from below. */
export function flyAway(arrow: Element | null) {
  if (!arrow || prefersStill()) return;
  arrow.animate(
    [
      { transform: "translateY(0)", easing: "ease-in" },
      { transform: "translateY(-30px)", offset: 0.4 },
      { transform: "translateY(30px)", offset: 0.4, easing: glide },
      { transform: "translateY(0)" },
    ],
    { duration: 460 },
  );
}

/**
 * Two new friends meet: their avatars come in from both sides, bump, and turn like keys
 * that open the same lock. Then the words appear. Parts are marked with `data-meet`.
 */
export function useMeeting(greeting: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = greeting.current;
    if (!element || prefersStill()) return;
    const parts = (name: string) =>
      element.querySelectorAll<HTMLElement>(`[data-meet="${name}"]`);
    const running: Animation[] = [];
    // "backwards" keeps each part in its first position until its turn comes.
    const play = (part: Element, frames: Keyframe[], duration: number, delay = 0) =>
      running.push(part.animate(frames, { duration, delay, fill: "backwards" }));

    for (const [name, side] of [
      ["left", -1],
      ["right", 1],
    ] as const) {
      for (const avatar of parts(name)) {
        play(
          avatar,
          [
            { transform: `translateX(${side * 130}px)`, opacity: 0, easing: "ease-in" },
            // Touching: the gap between them is 6px.
            { transform: `translateX(${side * -3}px)`, opacity: 1, offset: 0.55 },
            { transform: `translateX(${side * 9}px)`, offset: 0.76, easing: "ease-in-out" },
            { transform: "none" },
          ],
          700,
        );
        // On the avatar itself, so that it doesn't replace the movement above.
        play(
          avatar.firstElementChild!,
          [
            { transform: "none", easing: "ease-in-out" },
            { transform: `rotate(${side * 16}deg) scale(1.08)`, easing: "ease-in-out" },
            { transform: `rotate(${side * -7}deg) scale(1.04)`, easing: "ease-in-out" },
            { transform: "none" },
          ],
          560,
          640,
        );
      }
    }
    parts("after").forEach((part, index) =>
      play(
        part,
        [
          { opacity: 0, transform: "translateY(10px)", easing: glide },
          { opacity: 1, transform: "none" },
        ],
        400,
        950 + index * 130,
      ),
    );
    return () => running.forEach((animation) => animation.cancel());
  }, [greeting]);
}

/** Moves something to its own place from where it was on the screen, turning on the way. */
export function flyFrom(element: HTMLElement | null, from: DOMRect, delay = 0) {
  if (!element || prefersStill()) return;
  const to = element.getBoundingClientRect();
  const x = from.x + from.width / 2 - (to.x + to.width / 2);
  const y = from.y + from.height / 2 - (to.y + to.height / 2);
  // "translate" and "rotate" work on top of the element's own "transform".
  element.animate(
    [
      { translate: `${x}px ${y}px`, rotate: "-24deg" },
      { translate: "0 0", rotate: "0deg" },
    ],
    { duration: 520, delay, fill: "backwards", easing: "cubic-bezier(0.3, 1.25, 0.5, 1)" },
  );
}

/** A finished key ring turns, like a key in a lock. Resolves when it is done. */
export async function turnRing(ring: HTMLElement | null) {
  if (!ring || prefersStill()) return;
  const turning = ring.animate(
    [
      { transform: "none", easing: "ease-in-out" },
      { transform: "rotate(-16deg)", offset: 0.25, easing: "ease-in-out" },
      { transform: "rotate(90deg) scale(1.04)", offset: 0.8, easing: "ease-out" },
      { transform: "rotate(90deg)" },
    ],
    { duration: 680, fill: "forwards" },
  );
  // Cancelled when the box is closed meanwhile, which is fine too.
  await turning.finished.catch(() => {});
}

/** The hand waves while the greeting fades out. Resolves when it can be removed. */
export async function waveGoodbye(greeting: HTMLElement | null, hand: Element | null) {
  if (!greeting || !hand || prefersStill()) return;
  // Out of the way of the message that appears below, without moving itself.
  const { offsetTop } = greeting;
  Object.assign(greeting.style, {
    position: "absolute",
    insetInline: "0",
    top: `${offsetTop}px`,
    margin: "0",
  });
  hand.animate(
    { transform: [0, 22, -12, 22, -8, 0].map((angle) => `rotate(${angle}deg)`) },
    { duration: 650, easing: "ease-in-out" },
  );
  const fading = greeting.animate(
    { opacity: ["1", "0"] },
    { duration: 220, delay: 560, fill: "forwards", easing: "ease-out" },
  );
  // Cancelled when the chat is closed meanwhile, which is fine too.
  await fading.finished.catch(() => {});
}

/**
 * Animates messages that are added to an open chat: the conversation glides up to make
 * room, and the new bubble springs out of its writer's side. Older messages loaded above
 * don't move. `keys` are the messages in order, and each row has its key as `data-key`.
 */
export function useArrivals(list: RefObject<HTMLElement | null>, keys: string[]) {
  const shown = useRef<string[]>(null);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = keys;
    const element = list.current;
    if (!before || !element || prefersStill()) return;

    const known = new Set(before);
    const oldest = before.length ? keys.indexOf(before[0]) : -1;
    const added = keys.filter((key, index) => index > oldest && !known.has(key));
    // After a long absence, many appear at once. Moving them all would be noise.
    if (added.length === 0 || added.length > 5) return;

    const row = (key?: string) =>
      key === undefined
        ? null
        : element.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    const end = (one: HTMLElement) => one.offsetTop + one.offsetHeight;

    const last = row(keys.at(-1));
    const previousLast = row(before.at(-1));
    const atBottom = Math.abs(element.parentElement?.scrollTop ?? 0) < 40;
    if (atBottom && last && previousLast && end(last) > end(previousLast)) {
      element.animate(
        { transform: [`translateY(${end(last) - end(previousLast)}px)`, "none"] },
        // "add" lets several quick messages push on top of each other.
        { duration: 420, easing: glide, composite: "add" },
      );
    }
    for (const key of added) {
      const bubble = row(key);
      if (!bubble) continue;
      const mine = bubble.dataset.mine !== undefined;
      bubble.style.transformOrigin = mine ? "bottom right" : "bottom left";
      bubble.animate(
        { transform: [mine ? "translateY(14px) scale(0.8)" : "scale(0.7)", "none"] },
        { duration: 460, easing: spring },
      );
      // Added to the bubble's own see-through state while it is being sent.
      bubble.animate({ opacity: ["0", getComputedStyle(bubble).opacity] }, 160);
    }
  }, [list, keys]);
}

/** How far the conversation can be pulled aside, just enough to uncover the times. */
const furthest = 72;

/**
 * On touch screens, dragging the conversation to the left uncovers the time of every
 * message, and letting go covers them again. It only sets "--pull" on the list: my own
 * messages and the times move by it, and the others stay readable. The browser keeps handling up and down,
 * because the area around `list` has "touch-action: pan-y".
 */
export function usePullForTimes(list: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = list.current;
    const area = element?.parentElement;
    if (!element || !area) return;
    let startX: number | undefined;

    function start(event: PointerEvent) {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      startX = event.clientX;
    }
    function move(event: PointerEvent) {
      if (startX === undefined || !event.isPrimary) return;
      // The first few pixels may still be a tap.
      const distance = Math.max(0, startX - event.clientX - 8);
      // Follow the finger directly. Only letting go is animated.
      element!.dataset.pulling = "";
      // Follows the finger at first, then gets heavier towards the end.
      const pull = furthest * (1 - Math.exp(-distance / furthest));
      element!.style.setProperty("--pull", `${-pull}px`);
    }
    /** Also when the browser takes over because the finger went up or down. */
    function release(event: PointerEvent) {
      if (startX === undefined || !event.isPrimary) return;
      startX = undefined;
      if (!prefersStill()) delete element!.dataset.pulling;
      element!.style.removeProperty("--pull");
    }

    area.addEventListener("pointerdown", start);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", release);
    area.addEventListener("pointercancel", release);
    return () => {
      area.removeEventListener("pointerdown", start);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", release);
      area.removeEventListener("pointercancel", release);
    };
  }, [list]);
}
