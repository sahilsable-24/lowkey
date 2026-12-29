"use client";

import { useRef } from "react";
import { useKeyTurn } from "../chat/motion";
import { toneOf } from "../chat/tone";
import { placeOnRing } from "./key-ring";

const sizes = {
  small: { box: "size-10", key: "size-3 -mt-1.5 -ml-1.5 rounded-[4px]", radius: "14px" },
  medium: { box: "size-12", key: "size-3.5 -mt-1.75 -ml-1.75 rounded-[4.5px]", radius: "17px" },
};
/** More would be too small to tell apart. */
const mostKeys = 6;

/**
 * A small key ring with everyone's colour on it, bright for those who are here now. The
 * name is always shown beside it.
 */
export function GroupAvatar({
  members,
  size = "medium",
  turnOn,
}: {
  members: { id: string; here: boolean }[];
  size?: keyof typeof sizes;
  /** Turns like a key each time this changes, such as when a message arrives. */
  turnOn?: string;
}) {
  const element = useRef<HTMLSpanElement>(null);
  useKeyTurn(element, turnOn);
  const { box, key, radius } = sizes[size];
  const shown = members.slice(0, mostKeys);
  return (
    <span ref={element} aria-hidden="true" className={`relative block shrink-0 ${box}`}>
      <span className="absolute inset-1.5 rounded-full border-2 border-line" />
      {shown.map(({ id, here }, index) => (
        <span
          key={id}
          style={{ transform: placeOnRing(index, shown.length, radius) }}
          className={`absolute top-1/2 left-1/2 ${key} ${toneOf(id)} transition-opacity duration-300 motion-reduce:transition-none ${here ? "" : "opacity-40"}`}
        />
      ))}
    </span>
  );
}
