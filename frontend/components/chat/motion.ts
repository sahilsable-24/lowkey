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
