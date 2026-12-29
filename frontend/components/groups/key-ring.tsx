"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Avatar } from "../chat/avatar";
import { flyFrom } from "../chat/motion";

type Person = { id: string; display_name: string };
/** Where on the screen someone comes from, by their id. */
export type Origins = RefObject<Map<string, DOMRect>>;

/** Evenly around the ring, starting at the top. Turning it back keeps faces upright. */
export function placeOnRing(index: number, count: number, radius: string, scale = 1) {
  const angle = (index * 360) / count;
  return `rotate(${angle}deg) translateY(calc(-1 * ${radius})) rotate(${-angle}deg) scale(${scale})`;
}

const slide =
  "transition-transform duration-500 ease-[cubic-bezier(0.34,1.3,0.64,1)] motion-reduce:transition-none";

function Key({
  person,
  transform,
  origins,
}: {
  person: Person;
  transform: string;
  origins: Origins;
}) {
  const element = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const from = origins.current.get(person.id);
    origins.current.delete(person.id);
    if (from) flyFrom(element.current, from);
  }, [origins, person.id]);
  return (
    <li
      ref={element}
      style={{ transform }}
      className={`absolute top-1/2 left-1/2 -mt-5 -ml-5 rounded-[11px] outline-4 outline-surface-1 ${slide}`}
    >
      <Avatar id={person.id} name={person.display_name} size="small" />
      <span className="sr-only">{person.display_name}</span>
    </li>
  );
}

/**
 * A group as keys on a ring. The ring stands open while something is missing, and closes
 * when it is complete. `children` go in the middle.
 */
export function KeyRing({
  people,
  complete,
  origins,
  ref,
  children,
}: {
  people: Person[];
  complete: boolean;
  origins: Origins;
  ref: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const count = people.length;
  const scale = count <= 9 ? 1 : count <= 13 ? 0.76 : 0.6;
  return (
    <div className="relative mx-auto size-60">
      <div ref={ref} className="absolute inset-0">
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          // The opening is always halfway between the last key and the first.
          style={{ transform: `rotate(${-90 - 180 / count}deg)` }}
          className={`absolute inset-0 fill-none stroke-2 ${slide}`}
        >
          <circle
            cx="120"
            cy="120"
            r="98"
            pathLength="100"
            strokeLinecap="round"
            strokeDasharray={complete ? "50 0 50 0" : "44 12 44 0"}
            strokeDashoffset="-50"
            className={`transition-[stroke-dasharray,stroke] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              complete ? "stroke-foreground" : "stroke-line"
            }`}
          />
        </svg>
        <ul aria-label="In this group">
          {people.map((person, index) => (
            <Key
              key={person.id}
              person={person}
              transform={placeOnRing(index, count, "98px", scale)}
              origins={origins}
            />
          ))}
        </ul>
      </div>
      <div className="absolute inset-0 m-auto flex size-36 items-center justify-center">
        {children}
      </div>
    </div>
  );
}
