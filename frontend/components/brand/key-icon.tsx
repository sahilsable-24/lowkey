/** The key that stands for an invite. */
export function KeyIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={`fill-none stroke-current stroke-[1.5] ${className}`}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5.5" cy="10" r="3.5" />
      <path d="M9 10h9v3M14.5 10v2.5" />
    </svg>
  );
}
