import Link from "next/link";
import type { ComponentProps } from "react";

const variants = {
  primary: "bg-foreground text-background hover:bg-white/85",
  secondary: "bg-surface-2 text-foreground hover:bg-surface-3",
};

type Variant = keyof typeof variants;

function styles(variant: Variant, className: string) {
  return `inline-flex h-13 cursor-pointer items-center justify-center rounded-full px-7 text-body font-medium transition duration-150 motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:bg-surface-2 disabled:text-muted ${variants[variant]} ${className}`;
}

export function Button({
  variant = "primary",
  type = "button",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={styles(variant, className)}
      {...props}
    />
  );
}

/** Looks like a button, goes to another page. */
export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; className?: string }) {
  return <Link className={styles(variant, className)} {...props} />;
}
