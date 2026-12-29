"use client";

import { useRef } from "react";
import { avatarIdOf, titleOf, type Conversation } from "@/lib/api/conversations";
import { Button } from "../ui/button";
import { Avatar } from "./avatar";
import { useMe } from "./me";
import { useMeeting, waveGoodbye } from "./motion";

/** Shown in a chat between two people until the first message. */
export function NewChat({
  conversation,
  onWave,
  onGone,
}: {
  conversation: Conversation;
  /** Sends the wave. Called at once, so that leaving can't lose it. */
  onWave: () => void;
  /** After waving, once this has faded away. */
  onGone: () => void;
}) {
  const me = useMe();
  const greeting = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLSpanElement>(null);
  const waved = useRef(false);
  useMeeting(greeting);
  const friend = titleOf(conversation, me.id);

  function wave() {
    // A quick second tap must not send another one.
    if (waved.current) return;
    waved.current = true;
    waveGoodbye(greeting.current, hand.current).then(onGone);
    onWave();
  }

  return (
    <div
      ref={greeting}
      className="m-auto flex flex-col items-center px-6 py-6 text-center"
    >
      <div className="flex gap-1.5">
        <span data-meet="left">
          <Avatar id={me.id} name={me.display_name} size="large" />
        </span>
        <span data-meet="right">
          <Avatar id={avatarIdOf(conversation, me.id)} name={friend} size="large" />
        </span>
      </div>
      <div data-meet="after" className="mt-6">
        <p className="text-heading wrap-anywhere">You and {friend} are connected</p>
        <p className="mt-1 text-label text-muted">Keep it lowkey, or just wave.</p>
      </div>
      <div data-meet="after" className="mt-6">
        <Button variant="secondary" onClick={wave} className="gap-2">
          <span ref={hand} aria-hidden="true" className="inline-block origin-[70%_80%]">
            👋
          </span>
          Wave
        </Button>
      </div>
    </div>
  );
}
