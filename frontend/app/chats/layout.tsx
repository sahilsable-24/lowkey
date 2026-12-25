import type { Metadata } from "next";
import { QueryProvider } from "@/components/chat/query-provider";
import { ChatsScreen } from "./chats-screen";

export const metadata: Metadata = { title: "Chats | LowKey" };

/** Stays in place while moving between chats, and so does the live connection. */
export default function ChatsLayout({ children }: LayoutProps<"/chats">) {
  return (
    <QueryProvider>
      <ChatsScreen>{children}</ChatsScreen>
    </QueryProvider>
  );
}
