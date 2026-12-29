"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { blockPerson } from "@/lib/api/blocks";
import { refreshFriends } from "@/lib/api/friend-requests";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

type Props = {
  userId: string;
  name: string;
  /** Our chat. Without one, I'm blocking someone who sent me a request. */
  conversationId?: string;
  /** Called once their request is gone. After blocking in a chat, the list opens. */
  onBlocked?: () => void;
};

function BlockDialog({
  userId,
  name,
  conversationId,
  onBlocked,
  onClose,
}: Props & { onClose: () => void }) {
  const client = useQueryClient();
  const router = useRouter();
  const [state, setState] = useState<"asking" | "blocking" | "failed">("asking");

  async function confirm() {
    setState("blocking");
    try {
      await blockPerson(client, userId, conversationId);
      if (conversationId) {
        // The chat is about to leave the list, so there is nothing to stay for.
        router.replace("/chats");
        void refreshFriends(client);
      } else {
        await refreshFriends(client);
        onClose();
        onBlocked?.();
      }
    } catch {
      setState("failed");
      // Perhaps they took their request back just now. Then it leaves the screen.
      void refreshFriends(client);
    }
  }

  return (
    <Dialog
      title={`Block ${name}?`}
      text={
        conversationId
          ? "This chat leaves your list, and neither of you can write in it. They won't be told, but they may notice. You can unblock them under Requests."
          : "Their request goes away, and new ones won't reach you. They won't be told. You can unblock them at the bottom of this page."
      }
      onClose={onClose}
    >
      {state === "failed" && (
        <p role="alert" className="pt-3 text-label text-danger">
          They weren&apos;t blocked. Check your connection and try again.
        </p>
      )}
      <div className="flex gap-3 pt-6">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Cancel
        </Button>
        <Button onClick={confirm} disabled={state === "blocking"} className="flex-1">
          {state === "blocking" ? "Blocking" : "Block"}
        </Button>
      </div>
    </Dialog>
  );
}

/** At the top of a chat between two people, and beside a request. */
export function BlockButton({ className = "", ...props }: Props & { className?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Block ${props.name}`}
        onClick={() => setIsOpen(true)}
        className={`h-11 shrink-0 cursor-pointer rounded-full px-4 text-label text-muted transition duration-150 hover:text-foreground ${className}`}
      >
        Block
      </button>
      {isOpen && <BlockDialog {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}
