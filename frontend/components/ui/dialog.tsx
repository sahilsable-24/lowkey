"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

/** A small box over the page. It is open for as long as it is on screen. */
export function Dialog({
  title,
  text,
  onClose,
  children,
}: {
  title: string;
  text: string;
  /** Also called for the Escape key and the back gesture. */
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  // A layout effect, because it is undone while the box is still on the page. Only then
  // does closing give the keyboard back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-90 rounded-card bg-surface-1 p-6 text-foreground backdrop:bg-black/70 motion-safe:animate-settle"
    >
      <h2 id={`${id}-title`} className="text-heading wrap-anywhere">
        {title}
      </h2>
      <p id={`${id}-text`} className="pt-2 text-label text-muted">
        {text}
      </p>
      {children}
    </dialog>
  );
}
