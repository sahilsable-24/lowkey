"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { tryAgain } from "@/lib/api/client";
import { refreshFriends, RequestRefused, sendRequest } from "@/lib/api/friend-requests";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

function AddFriendDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setSentTo(undefined);
    setError(undefined);
    setSending(true);
    try {
      const request = await sendRequest(username.trim().replace(/^@/, ""));
      setSentTo(request.username);
      // Ready for another one.
      setUsername("");
      void refreshFriends(client);
    } catch (problem) {
      setError(problem instanceof RequestRefused ? problem.message : tryAgain);
    }
    setSending(false);
    input.current?.focus();
  }

  return (
    <Dialog
      title="Add by username"
      text="They get a request, and you can chat once they accept."
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate className="pt-6">
        <Field
          ref={input}
          label="Username"
          placeholder="@username"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          value={username}
          error={error}
          onChange={(event) => {
            setUsername(event.target.value);
            setError(undefined);
            setSentTo(undefined);
          }}
        />
        {/* Always here, or screen readers may miss the text that appears in it. */}
        <p role="status" className="text-label not-empty:pt-2">
          {sentTo && `Request sent to @${sentTo}.`}
        </p>
        <div className="flex gap-3 pt-6">
          <Button variant="secondary" size="small" onClick={onClose} className="flex-1">
            Close
          </Button>
          <Button
            type="submit"
            size="small"
            disabled={sending || username.trim() === ""}
            className="flex-1"
          >
            {sending ? "Sending" : "Send request"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Goes slightly too far and settles back, like the bubbles in a chat. */
const springy =
  "transition-transform duration-400 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none";
/** Starts straight, so the cards fan out when the page opens. */
const card = `absolute size-8.5 rounded-[10px] starting:translate-x-0 starting:rotate-0 ${springy}`;

/** The "+" beside the heading of the chat list. */
export function AddFriendButton() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Add by username"
        onClick={() => setIsOpen(true)}
        data-open={isOpen || undefined}
        className="group relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-input"
      >
        {/* Two people, fanned out behind the plus. They spread when it is pointed at. */}
        <span
          aria-hidden="true"
          className={`${card} -translate-x-1 -rotate-18 bg-tone-clay group-hover:-translate-x-2.5 group-hover:-rotate-32 group-data-open:-translate-x-2.5 group-data-open:-rotate-32`}
        />
        <span
          aria-hidden="true"
          className={`${card} translate-x-1 rotate-18 bg-tone-slate group-hover:translate-x-2.5 group-hover:rotate-32 group-data-open:translate-x-2.5 group-data-open:rotate-32`}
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
      {isOpen && <AddFriendDialog onClose={() => setIsOpen(false)} />}
    </>
  );
}
