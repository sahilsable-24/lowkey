"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { deleteMessage } from "@/lib/api/delete-message";

/** Beside my own bubble on hover. On touch screens only screen readers find it. */
export function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Delete message"
      onClick={onClick}
      className="grid size-10 cursor-pointer place-items-center text-muted transition duration-150 hover:text-foreground pointer-fine:absolute pointer-fine:top-1/2 pointer-fine:right-full pointer-fine:-translate-y-1/2 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-coarse:sr-only"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-4 fill-none stroke-current stroke-[1.5]"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9" />
      </svg>
    </button>
  );
}

const holdFor = 450;

/** Calls `onHold` when a finger rests on the element. Scrolling or dragging cancels it. */
export function useHold() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (onHold: () => void) => ({
    onPointerDown: (event: PointerEvent) => {
      cancel();
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(onHold, holdFor);
    },
    onPointerMove: (event: PointerEvent) => {
      const { x, y } = start.current;
      if (Math.hypot(event.clientX - x, event.clientY - y) > 8) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
  });
}

/** Asks first, because it can't be undone. */
export function DeleteDialog({
  conversationId,
  messageId,
  onClose,
}: {
  conversationId: string;
  messageId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<"asking" | "deleting" | "failed">("asking");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function confirm() {
    setState("deleting");
    try {
      await deleteMessage(client, conversationId, messageId);
      onClose();
    } catch {
      setState("failed");
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      aria-describedby="delete-text"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-90 rounded-card bg-surface-1 p-6 text-foreground backdrop:bg-black/70 motion-safe:animate-settle"
    >
      <h2 id="delete-title" className="text-heading">
        Delete this message?
      </h2>
      <p id="delete-text" className="pt-2 text-label text-muted">
        It will be gone for everyone in this chat. You can&apos;t undo this.
      </p>
      {state === "failed" && (
        <p role="alert" className="pt-3 text-label text-danger">
          It wasn&apos;t deleted. Check your connection and try again.
        </p>
      )}
      <div className="flex gap-3 pt-6">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Cancel
        </Button>
        <Button onClick={confirm} disabled={state === "deleting"} className="flex-1">
          {state === "deleting" ? "Deleting" : "Delete"}
        </Button>
      </div>
    </dialog>
  );
}
