import Link from "next/link";

/** Back to the list. Only on phones, where the list and the page don't fit together. */
export function BackLink() {
  return (
    <Link
      href="/chats"
      aria-label="Back to messages"
      className="-ml-3 flex size-11 shrink-0 items-center justify-center md:hidden"
    >
      <svg
        width="12"
        height="20"
        viewBox="0 0 12 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M10 2 2 10l8 8" />
      </svg>
    </Link>
  );
}
