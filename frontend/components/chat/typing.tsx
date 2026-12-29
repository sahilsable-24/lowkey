"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { Conversation } from "@/lib/api/conversations";
import type { TypingBoard } from "@/lib/api/typing";
import { Avatar } from "./avatar";

export const TypingContext = createContext<TypingBoard | undefined>(undefined);

function useBoard(): TypingBoard {
  const board = useContext(TypingContext);
  if (!board) throw new Error("Typing is only for the chat pages");
  return board;
}

/** The people typing in this chat. */
export function useWhoIsTyping(conversation: Conversation): Conversation["members"] {
  const board = useBoard();
  const typing = useSyncExternalStore(board.subscribe, board.current, board.current);
  return conversation.members.filter(({ id }) =>
    typing.some((one) => one.conversation_id === conversation.id && one.user_id === id),
  );
}

const repeatEvery = 2500;
const pauseAfter = 4000;

/** Returns a function to call with the text whenever it changes. */
export function useTypingSignal(conversationId: string): (text: string) => void {
  const board = useBoard();
  const lastSent = useRef(0);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  function stop() {
    clearTimeout(pause.current);
    if (lastSent.current === 0) return;
    lastSent.current = 0;
    board.send(conversationId, false);
  }

  // Leaving the chat with something half written.
  const stopNow = useRef(stop);
  useEffect(() => {
    stopNow.current = stop;
  });
  useEffect(() => () => stopNow.current(), []);

  return (text) => {
    if (text.trim() === "") return stop();
    clearTimeout(pause.current);
    pause.current = setTimeout(stop, pauseAfter);
    if (Date.now() - lastSent.current < repeatEvery) return;
    lastSent.current = Date.now();
    board.send(conversationId, true);
  };
}

const delays = ["", "[animation-delay:160ms]", "[animation-delay:320ms]"];

/** A bubble with three breathing dots. It makes room for itself, and closes again. */
export function TypingBubble({ conversation }: { conversation: Conversation }) {
  const [writer] = useWhoIsTyping(conversation);
  const active = writer !== undefined;
  const isGroup = conversation.type === "group";
  return (
    <div
      aria-hidden="true"
      className={`grid shrink-0 px-4 transition-[grid-template-rows,opacity,margin] duration-300 ease-out motion-reduce:transition-none md:px-10 ${
        active ? "-mt-3 mb-6 grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"
      }`}
    >
      <div className="relative min-h-0 overflow-hidden">
        {isGroup && writer && (
          <span key={writer.id} className="absolute top-2 left-0 motion-safe:animate-appear">
            <Avatar id={writer.id} name={writer.display_name} size="tiny" />
          </span>
        )}
        <div
          className={`flex h-11 w-fit origin-bottom-left items-center gap-1.5 rounded-bubble bg-surface-3 px-4 transition-transform duration-300 ease-out motion-reduce:transition-none ${isGroup ? "ml-10" : ""} ${
            active ? "scale-100" : "scale-75"
          }`}
        >
          {delays.map((delay) => (
            <span
              key={delay}
              className={`size-2 rounded-full bg-foreground opacity-40 ${active ? `motion-safe:animate-breathe ${delay}` : ""}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** "typing..." for the chat list, with dots that move one after another. */
export function TypingText({ names }: { names?: string }) {
  return (
    <span className="text-foreground motion-safe:animate-appear">
      {names && `${names} `}typing
      {delays.map((delay) => (
        <span
          key={delay}
          className={`inline-block opacity-40 motion-safe:animate-breathe ${delay}`}
        >
          .
        </span>
      ))}
    </span>
  );
}
