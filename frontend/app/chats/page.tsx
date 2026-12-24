import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { Welcome } from "./welcome";

export const metadata: Metadata = { title: "Chats | LowKey" };

/** Placeholder until the chat screen is built. */
export default function ChatsPage() {
  return (
    <main className="flex min-h-dvh flex-col p-6 md:p-14">
      <Logo />
      <Welcome />
    </main>
  );
}
