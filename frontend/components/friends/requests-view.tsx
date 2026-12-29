"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { tryAgain } from "@/lib/api/client";
import {
  acceptRequest,
  cancelRequest,
  declineRequest,
  friendRequestsQuery,
  refreshFriends,
  RequestGone,
  type FriendRequest,
} from "@/lib/api/friend-requests";
import { BackLink } from "../chat/back-link";
import { useMe } from "../chat/me";
import { Button } from "../ui/button";
import { BlockButton } from "./block-person";
import { BlockedList } from "./blocked-list";
import { PeopleSection, PersonRow } from "./people-section";

/** Accepting gives the id of the new chat. */
type Answer = (request: FriendRequest) => Promise<string | void>;

export function RequestsView() {
  const me = useMe();
  const client = useQueryClient();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, isError } = useQuery(friendRequestsQuery);
  // The requests being answered right now.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();

  const focusHeading = () => heading.current?.focus({ preventScroll: true });

  async function answer(request: FriendRequest, action: Answer) {
    setError(undefined);
    setBusy((ids) => new Set(ids).add(request.id));
    try {
      const chatId = await action(request);
      // First, so that a new chat is known when it opens.
      await refreshFriends(client);
      if (chatId) return router.push(`/chats/${chatId}`);
      // Its buttons are gone, so the keyboard needs a new place to continue from.
      focusHeading();
    } catch (problem) {
      const isGone = problem instanceof RequestGone;
      setError(isGone ? "That request is no longer there." : tryAgain);
      if (isGone) await refreshFriends(client);
    }
    setBusy((ids) => new Set([...ids].filter((id) => id !== request.id)));
  }

  const buttonFor = (
    request: FriendRequest,
    label: string,
    action: Answer,
    variant?: "secondary",
  ) => (
    <Button
      size="small"
      variant={variant}
      disabled={busy.has(request.id)}
      aria-label={`${label} ${request.display_name}`}
      onClick={() => answer(request, action)}
    >
      {label}
    </Button>
  );

  return (
    <div className="min-w-0 flex-1 overflow-y-auto px-5 pb-8 md:px-10">
      <div className="mx-auto max-w-150">
        <div className="flex items-center pt-6 md:pt-8">
          <BackLink />
          <h2 ref={heading} tabIndex={-1} className="text-title outline-none">
            Requests
          </h2>
        </div>
        {error && (
          <p role="alert" className="pt-4 text-label text-danger">
            {error}
          </p>
        )}
        {!data && isError && (
          <p role="alert" className="pt-8 text-label text-danger">
            {tryAgain}
          </p>
        )}
        {data && (
          <>
            <PeopleSection title="Received">
              {data.received.map((request) => (
                <PersonRow
                  key={request.id}
                  person={request}
                  detail="wants to chat"
                  stacked
                  aside={
                    <BlockButton
                      userId={request.user_id}
                      name={request.display_name}
                      onBlocked={focusHeading}
                      className="max-sm:-mr-4"
                    />
                  }
                >
                  {buttonFor(request, "Accept", acceptRequest)}
                  {buttonFor(request, "Decline", declineRequest, "secondary")}
                </PersonRow>
              ))}
            </PeopleSection>
            <PeopleSection title="Sent">
              {data.sent.map((request) => (
                <PersonRow key={request.id} person={request} detail="· Pending">
                  {buttonFor(request, "Cancel", cancelRequest, "secondary")}
                </PersonRow>
              ))}
            </PeopleSection>
            {data.received.length + data.sent.length === 0 && (
              <p className="pt-8 text-muted">Nothing waiting.</p>
            )}
            <p className="pt-10 text-label text-muted">
              Only people who know your username, @{me.username}, can send you a request.
              Block anyone, any time.
            </p>
            <BlockedList onUnblocked={focusHeading} />
          </>
        )}
      </div>
    </div>
  );
}
