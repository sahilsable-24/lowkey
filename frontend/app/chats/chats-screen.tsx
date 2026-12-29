"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Avatar } from "@/components/chat/avatar";
import { ConversationList } from "@/components/chat/conversation-list";
import { MeContext, type Me } from "@/components/chat/me";
import { useLeaveWarning, useSameAccount } from "@/components/chat/session-guards";
import { TypingContext } from "@/components/chat/typing";
import { AddFriendButton } from "@/components/friends/add-friend";
import { RequestsLink } from "@/components/friends/requests-link";
import { api, tryAgain } from "@/lib/api/client";
import { friendRequestsQuery, refreshFriends } from "@/lib/api/friend-requests";
import { openLiveConnection } from "@/lib/api/live";
import { catchUp, receiveDeleted, receiveMessage, refresh } from "@/lib/api/messages";
import { followPresence } from "@/lib/api/presence";
import { receiveRead } from "@/lib/api/reading";
import { hasUnsent } from "@/lib/api/send-message";
import { TypingBoard } from "@/lib/api/typing";
import { clearDeviceKeys, loadDeviceKeys } from "@/lib/crypto/device-keys";

export function ChatsScreen({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // A chat or the requests, beside the list.
  const pageIsOpen = usePathname() !== "/chats";
  const [me, setMe] = useState<Me>();
  const [typingBoard] = useState(() => new TypingBoard());
  const [error, setError] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  // Set after the first click on "Log out" if messages would be lost.
  const [losesUnsent, setLosesUnsent] = useState(false);
  useSameAccount(me?.id);
  useLeaveWarning();

  useEffect(() => {
    let ignore = false;
    async function load() {
      const { data, response } = await api.GET("/me");
      if (ignore) return;
      if (response.status === 401) {
        await clearDeviceKeys();
        return router.replace("/login");
      }
      if (!data) return setError(tryAgain);
      // Browsers sometimes clear stored data. The password can unlock the keys again.
      const keys = await loadDeviceKeys(data.id);
      if (ignore) return;
      if (keys) setMe({ ...data, keys });
      else router.replace("/login?unlock");
    }
    load().catch(() => {
      if (!ignore) setError(tryAgain);
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  useEffect(() => {
    if (!me) return;
    // Also runs when this login is ended from another tab.
    const live = openLiveConnection(async () => {
      await clearDeviceKeys().catch(() => {});
      router.replace("/login");
    });
    // Whatever was sent while disconnected never arrives here, so fetch on every connect.
    live.socket.on("connect", () => {
      catchUp(queryClient);
      void refresh(queryClient, friendRequestsQuery.queryKey);
    });
    live.socket.on("friends:changed", () => void refreshFriends(queryClient));
    live.socket.on("message:new", (message) => {
      if (message.sender_id) {
        const { conversation_id, sender_id: user_id } = message;
        typingBoard.stopped({ conversation_id, user_id });
      }
      void receiveMessage(queryClient, message, me);
    });
    live.socket.on("message:deleted", (message) =>
      receiveDeleted(queryClient, message),
    );
    live.socket.on("message:read", (read) => receiveRead(queryClient, read));
    const detachTyping = typingBoard.attach(live.socket);
    const detachPresence = followPresence(queryClient, live.socket);
    return () => {
      detachTyping();
      detachPresence();
      live.close();
    };
  }, [me, router, queryClient, typingBoard]);

  async function logOut() {
    setError(undefined);
    const mustAsk = !losesUnsent && hasUnsent(queryClient);
    setLosesUnsent(mustAsk);
    if (mustAsk) return;
    setLeaving(true);
    try {
      const { response } = await api.POST("/auth/logout");
      if (response.ok) {
        await clearDeviceKeys();
        return router.replace("/login");
      }
    } catch {
      // Handled below, together with refusals from the backend.
    }
    setLeaving(false);
    setError(tryAgain);
  }

  // Phones show either the list or the open chat, wider screens show both.
  return (
    <MeContext value={me}>
      <TypingContext value={typingBoard}>
        <div className="flex h-dvh">
          <div
            className={`${pageIsOpen ? "max-md:hidden" : ""} flex w-full flex-col px-5 md:w-90 md:shrink-0 md:border-r md:border-divider md:bg-surface-1 md:px-4`}
          >
            <div className="flex items-center justify-between px-2 pt-7 pb-5 max-md:px-0">
              <h1 className="text-title">Messages</h1>
              {me && <AddFriendButton />}
            </div>
            <nav aria-label="Chats" className="min-h-0 flex-1 overflow-y-auto">
              {me && (
                <>
                  <RequestsLink />
                  <ConversationList />
                </>
              )}
            </nav>
            {error && (
              <p role="alert" className="px-2 pt-3 text-label text-danger">
                {error}
              </p>
            )}
            {losesUnsent && (
              <p role="alert" className="px-2 pt-3 text-label text-danger">
                Some messages haven&apos;t been sent yet. Logging out deletes them.
              </p>
            )}
            {me && (
              <div className="my-4 flex items-center gap-3 rounded-input bg-surface-2 p-3 md:my-6">
                <Avatar id={me.id} name={me.display_name} size="small" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{me.display_name}</p>
                  <p className="truncate text-caption text-muted">@{me.username}</p>
                </div>
                <button
                  type="button"
                  disabled={leaving}
                  onClick={logOut}
                  className="h-11 shrink-0 cursor-pointer rounded-full bg-surface-3 px-4 text-label transition duration-150 hover:bg-line disabled:pointer-events-none disabled:text-muted"
                >
                  {leaving ? "Logging out" : losesUnsent ? "Log out anyway" : "Log out"}
                </button>
              </div>
            )}
          </div>
          <main className={`${pageIsOpen ? "" : "max-md:hidden"} flex min-w-0 flex-1`}>
            {me
              ? children
              : error && (
                  // On phones the list, with its own copy of this, is hidden.
                  <p role="alert" className="m-auto px-6 text-label text-danger md:hidden">
                    {error}
                  </p>
                )}
          </main>
        </div>
      </TypingContext>
    </MeContext>
  );
}
