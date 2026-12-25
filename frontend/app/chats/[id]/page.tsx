import { ChatView } from "@/components/chat/chat-view";

export default async function ChatPage({ params }: PageProps<"/chats/[id]">) {
  return <ChatView conversationId={(await params).id} />;
}
