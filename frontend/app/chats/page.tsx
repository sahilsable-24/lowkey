import { Logo } from "@/components/brand/logo";

/** Fills the space beside the list on wide screens until a chat is opened. */
export default function NoChatOpen() {
  return (
    <div className="flex flex-1 items-center justify-center text-muted">
      <Logo />
    </div>
  );
}
