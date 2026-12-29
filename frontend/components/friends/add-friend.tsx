"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { tryAgain } from "@/lib/api/client";
import { refreshFriends, RequestRefused, sendRequest } from "@/lib/api/friend-requests";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

export function AddFriendDialog({ onClose }: { onClose: () => void }) {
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
