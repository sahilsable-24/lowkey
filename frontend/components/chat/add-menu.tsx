"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AddFriendDialog } from "../friends/add-friend";
import { CreateGroupDialog } from "../groups/create-group";
import { flyFrom } from "./motion";

/** Goes slightly too far and settles back, like the bubbles in a chat. */
const springy =
  "transition duration-400 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none";
/** Starts straight, so the cards fan out when the page opens. */
const card = `absolute size-8.5 rounded-[10px] starting:translate-x-0 starting:rotate-0 ${springy}`;

const icon = "size-5 fill-none stroke-current stroke-[1.5]";

/** `data-card` marks the coloured card, which comes flying out of the button. */
function Choice({
  tone,
  title,
  text,
  onClick,
  children,
}: {
  tone: string;
  title: string;
  text: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group/choice flex w-full cursor-pointer items-center gap-3 rounded-bubble p-3 text-left transition-colors duration-150 hover:bg-surface-3 focus-visible:-outline-offset-2"
    >
      <span
        data-card
        className={`flex size-11 shrink-0 items-center justify-center rounded-input text-white ${tone}`}
      >
        <span className={`${springy} group-hover/choice:-rotate-12`}>{children}</span>
      </span>
      <span className="min-w-0 motion-safe:animate-appear">
        <span className="block font-medium">{title}</span>
        <span className="block text-label text-muted">{text}</span>
      </span>
    </button>
  );
}

/** The "+" beside the heading of the chat list, and the choices behind it. */
export function AddMenu() {
  const area = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<"friend" | "group">();

  useLayoutEffect(() => {
    if (!isOpen) return;
    const from = button.current!.getBoundingClientRect();
    area.current!
      .querySelectorAll<HTMLElement>("[data-card]")
      .forEach((one, index) => flyFrom(one, from, index * 50));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!area.current?.contains(event.target as Node)) setIsOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      button.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  function choose(which: "friend" | "group") {
    setIsOpen(false);
    // The keyboard returns here when the box closes.
    button.current?.focus();
    setDialog(which);
  }

  return (
    <div
      ref={area}
      className="relative"
      onBlur={(event) => {
        // Moving on with the Tab key.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) setIsOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label="Add people"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        data-open={isOpen || undefined}
        className="group relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-input"
      >
        {/* Two people, fanned out behind the plus. In the menu they become the choices. */}
        <span
          aria-hidden="true"
          className={`${card} -translate-x-1 -rotate-18 bg-tone-clay group-hover:-translate-x-2.5 group-hover:-rotate-32 group-data-open:translate-x-0 group-data-open:rotate-0 group-data-open:opacity-0`}
        />
        <span
          aria-hidden="true"
          className={`${card} translate-x-1 rotate-18 bg-tone-slate group-hover:translate-x-2.5 group-hover:rotate-32 group-data-open:translate-x-0 group-data-open:rotate-0 group-data-open:opacity-0`}
        />
        <span
          aria-hidden="true"
          className={`${card} flex items-center justify-center bg-foreground text-background motion-safe:group-active:scale-90`}
        >
          <svg
            viewBox="0 0 16 16"
            className={`size-4 fill-none stroke-current stroke-2 ${springy} group-hover:rotate-90 group-data-open:rotate-135`}
            strokeLinecap="round"
          >
            <path d="M8 2v12M2 8h12" />
          </svg>
        </span>
      </button>
      {isOpen && (
        <div className="absolute top-full right-0 z-10 mt-2 w-72 rounded-card border border-line bg-surface-2 p-2">
          <Choice
            tone="bg-tone-clay"
            title="Add by username"
            text="Find a friend on LowKey"
            onClick={() => choose("friend")}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className={icon} strokeLinecap="round">
              <circle cx="10" cy="10" r="3" />
              <path d="M13 7v4a2 2 0 0 0 4 0v-1a7 7 0 1 0-3 5.7" />
            </svg>
          </Choice>
          <Choice
            tone="bg-tone-slate"
            title="Create a group"
            text="A few friends on one ring"
            onClick={() => choose("group")}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className={icon}>
              <circle cx="10" cy="10" r="6.5" />
              <g className="fill-current stroke-none">
                <rect x="7.75" y="1.25" width="4.5" height="4.5" rx="1.4" />
                <rect x="2.1" y="11" width="4.5" height="4.5" rx="1.4" />
                <rect x="13.4" y="11" width="4.5" height="4.5" rx="1.4" />
              </g>
            </svg>
          </Choice>
        </div>
      )}
      {dialog === "friend" && <AddFriendDialog onClose={() => setDialog(undefined)} />}
      {dialog === "group" && <CreateGroupDialog onClose={() => setDialog(undefined)} />}
    </div>
  );
}
