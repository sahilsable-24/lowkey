import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { JoinGroup } from "@/components/groups/join-group";

export const metadata: Metadata = { title: "You're invited | LowKey" };

/** Where an invite link leads. */
export default function JoinPage() {
  return (
    <main className="relative grid min-h-dvh place-items-center px-6 py-24">
      <div className="absolute top-6 left-6 md:top-14 md:left-14">
        <Logo />
      </div>
      <JoinGroup />
    </main>
  );
}
