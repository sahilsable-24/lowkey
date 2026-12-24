"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";

type FieldProps = Omit<ComponentProps<"input">, "id"> & {
  label: string;
  error?: string;
  /** Extra help shown underneath, such as the password checklist. */
  hint?: ReactNode;
};

/** A labelled text box with an optional error. Password boxes get a show/hide button. */
export function Field({ label, error, hint, type, ...props }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const isPassword = type === "password";
  const [shown, setShown] = useState(false);
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(" ");

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-label text-muted">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && shown ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`h-13 w-full rounded-input border border-line bg-surface-1 pl-4 text-body transition-colors duration-150 placeholder:text-muted hover:border-muted focus:border-foreground focus:ring-1 focus:ring-foreground focus:outline-none aria-invalid:border-danger aria-invalid:focus:ring-danger ${isPassword ? "pr-18" : "pr-4"}`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={shown ? "Hide password" : "Show password"}
            onClick={() => setShown(!shown)}
            className="absolute inset-y-1 right-1 cursor-pointer rounded-lg px-3 text-label text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-offset-0"
          >
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-2 text-label text-danger">
          {error}
        </p>
      )}
      {hint && <div id={hintId}>{hint}</div>}
    </div>
  );
}
