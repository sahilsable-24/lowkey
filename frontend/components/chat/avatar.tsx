"use client";

import { useRef } from "react";
import { useKeyTurn } from "./motion";

const sizes = {
  small: "size-10 rounded-[11px] text-body",
  medium: "size-12 rounded-[13px] text-heading",
};

const tones = [
  "bg-tone-moss",
  "bg-tone-clay",
  "bg-tone-slate",
  "bg-tone-plum",
  "bg-tone-teal",
  "bg-tone-ochre",
];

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
  // The end of an id is random. The start is the time it was made.
  const tone = tones[parseInt(id.slice(-6), 16) % tones.length];
  return (
    <span
      ref={element}
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center font-semibold text-white ${tone} ${sizes[size]}`}
    >
      {initial}
    </span>
  );
}
