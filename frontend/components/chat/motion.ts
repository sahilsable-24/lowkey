"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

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
