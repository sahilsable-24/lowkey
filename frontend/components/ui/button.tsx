import Link from "next/link";
import type { ComponentProps } from "react";

const variants = {
  primary: "bg-foreground text-background hover:bg-white/85",
  secondary: "bg-surface-2 text-foreground hover:bg-surface-3",
};

const sizes = {
  normal: "h-13 px-7 text-body",
  small: "h-11 px-5 text-label",
};

type Variant = keyof typeof variants;
type Size = keyof typeof sizes;

function styles(variant: Variant, className: string, size: Size = "normal") {
  return `inline-flex cursor-pointer items-center justify-center rounded-full font-medium transition duration-150 motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:bg-surface-2 disabled:text-muted ${sizes[size]} ${variants[variant]} ${className}`;
}

export function Button({
  variant = "primary",
  size,
  type = "button",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return (
    <button
      type={type}
      className={styles(variant, className, size)}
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
