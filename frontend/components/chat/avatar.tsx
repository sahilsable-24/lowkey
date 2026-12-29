"use client";

import { useRef } from "react";
import { useKeyTurn } from "./motion";
import { toneOf } from "./tone";

const sizes = {
  tiny: "size-7 rounded-[8px] text-caption",
  small: "size-10 rounded-[11px] text-body",
  medium: "size-12 rounded-[13px] text-heading",
  large: "size-20 rounded-[22px] text-title",
};

/**
 * The first letter of a name, on a colour that always stays the same for the same `id`.
 * The name itself is always shown beside it.
 */
export function Avatar({
  id,
  name,
  size = "medium",
  turnOn,
}: {
  id: string;
  name: string;
  size?: keyof typeof sizes;
  /** Turns like a key each time this changes, such as when a message arrives. */
  turnOn?: string;
}) {
  const element = useRef<HTMLSpanElement>(null);
  useKeyTurn(element, turnOn);
  // Spreading keeps emoji and other long characters whole.
  const initial = [...name.trim()][0]?.toUpperCase();
  return (
    <span
      ref={element}
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center font-semibold text-white ${toneOf(id)} ${sizes[size]}`}
    >
      {initial}
    </span>
  );
}
