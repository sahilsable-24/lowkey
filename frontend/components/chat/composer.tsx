"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { flyAway } from "./motion";
import { useTypingSignal } from "./typing";

// The server accepts about this much.
const longest = 4000;

/** On phones, Enter starts a new line and the button sends. */
const usesTouchKeyboard = () => window.matchMedia("(pointer: coarse)").matches;

export function Composer({
  conversationId,
  placeholder,
  onSend,
}: {
  conversationId: string;
  placeholder: string;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const signalTyping = useTypingSignal(conversationId);
  const arrow = useRef<SVGSVGElement>(null);
  const ready = text.trim() !== "";

  function send() {
    if (!ready) return;
    onSend(text.trim());
    setText("");
    signalTyping("");
    flyAway(arrow.current);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function onKeyDown(event: KeyboardEvent) {
    // While composing, as in Hindi or Japanese, Enter only picks a word.
    // Safari says it has already finished composing by then, and only 229 gives it away.
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key !== "Enter" || event.shiftKey || composing) return;
    if (usesTouchKeyboard()) return;
    event.preventDefault();
    send();
  }

  return (
    <form onSubmit={submit} className="shrink-0 px-4 pt-2 pb-4 md:px-10 md:pb-7">
      <div className="flex items-end rounded-bubble border border-transparent bg-surface-2 transition-colors duration-150 focus-within:border-line">
        <textarea
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            signalTyping(event.target.value);
          }}
          onKeyDown={onKeyDown}
          rows={1}
          maxLength={longest}
          placeholder={placeholder}
          aria-label="Message"
          className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-3 pl-4 outline-none placeholder:text-muted"
        />
        <button
          type="submit"
          aria-label="Send"
          disabled={!ready}
          // Keeps the phone keyboard open after sending.
          onPointerDown={(event) => event.preventDefault()}
          className="group flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-bubble disabled:cursor-default"
        >
          <span className="flex size-9 items-center justify-center overflow-hidden rounded-[9px] bg-foreground text-background transition duration-200 motion-safe:group-active:scale-90 motion-safe:group-disabled:scale-90 group-disabled:bg-surface-3 group-disabled:text-muted">
            <svg
              ref={arrow}
              width="14"
              height="16"
              viewBox="0 0 14 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 15V1M1 7l6-6 6 6" />
            </svg>
          </span>
        </button>
      </div>
    </form>
  );
}
