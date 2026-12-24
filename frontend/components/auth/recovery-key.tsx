"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/** Shows a new recovery key. This is the only time it can be seen. */
export function RecoveryKey({
  value,
  onSaved,
}: {
  value: string;
  onSaved: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    heading.current?.focus();
    // Ask before closing or refreshing, because the key can't be shown again.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(value);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <div>
      <h1 ref={heading} tabIndex={-1} className="text-title outline-none">
        Save your recovery key
      </h1>
      <p className="mt-3 text-muted">
        If you forget your password, this is the only way to get your old messages
        back. We can&apos;t see it, and it won&apos;t be shown again.
      </p>
      <p className="mt-8 grid grid-cols-4 gap-y-3 rounded-card bg-surface-1 px-4 py-6 text-center text-heading select-all">
        {value.split("-").map((group, index) => (
          <span key={index}>
            {group}
            {index < 7 && <span className="sr-only">-</span>}
          </span>
        ))}
      </p>
      <div className="mt-5 flex flex-col gap-3">
        <Button variant="secondary" onClick={copyKey}>
          {copy === "done" ? "Copied" : "Copy"}
        </Button>
        <Button onClick={onSaved}>I&apos;ve saved it</Button>
      </div>
      <p role="status" className="mt-4 text-center text-label text-muted">
        {copy === "failed"
          ? "Couldn't copy it. Write it down instead."
          : "Keep it somewhere safe, away from your password."}
      </p>
    </div>
  );
}
