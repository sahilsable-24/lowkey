// Who is typing right now. Only the fact is shared, never the text, and nobody stores it.

import type { LiveConnection, Typing } from "./live";

// The other side repeats itself every few seconds, so silence means they are gone.
const forgetAfter = 6000;

type Person = Pick<Typing, "conversation_id" | "user_id">;
const keyOf = (one: Person) => `${one.conversation_id} ${one.user_id}`;

/** Keeps track for all chats. Made once, and shared by the chat pages. */
export class TypingBoard {
  #socket?: LiveConnection;
  #timers = new Map<string, ReturnType<typeof setTimeout>>();
  #listeners = new Set<() => void>();
  /** Replaced, never changed, so that React notices. */
  #typing: Person[] = [];

  /** Returns a function that stops listening. */
  attach(socket: LiveConnection): () => void {
    this.#socket = socket;
    const receive = (signal: Typing) => {
      this.stopped(signal);
      if (!signal.typing) return;
      const timer = setTimeout(() => this.stopped(signal), forgetAfter);
      this.#timers.set(keyOf(signal), timer);
      this.#show([...this.#typing, signal]);
    };
    const reset = () => {
      this.#timers.forEach(clearTimeout);
      this.#timers.clear();
      this.#show([]);
    };
    socket.on("typing", receive);
    socket.on("disconnect", reset);
    return () => {
      socket.off("typing", receive);
      socket.off("disconnect", reset);
      reset();
      this.#socket = undefined;
    };
  }

  /** Also when their message arrives, which can overtake the signal. */
  stopped(person: Person) {
    const key = keyOf(person);
    clearTimeout(this.#timers.get(key));
    if (this.#timers.delete(key)) {
      this.#show(this.#typing.filter((one) => keyOf(one) !== key));
    }
  }

  /** Lost if the connection is down. Arriving late would be worse. */
  send(conversationId: string, typing: boolean) {
    this.#socket?.volatile.emit("typing", { conversation_id: conversationId, typing });
  }

  #show(typing: Person[]) {
    this.#typing = typing;
    this.#listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  current = () => this.#typing;
}
