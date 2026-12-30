"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Conversation } from "@/lib/api/conversations";
import { refreshFriends } from "@/lib/api/friend-requests";
import { removeFromGroup } from "@/lib/api/groups";
import { dropUnsent } from "@/lib/api/send-message";
import { forgetPeople } from "@/lib/crypto/known-people";
import { Avatar } from "../chat/avatar";
import { useMe } from "../chat/me";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

type Member = Conversation["members"][number];

/** What leaving means, which depends on who I am in the group. */
function aboutLeaving(group: Conversation, myId: string): string {
  // In the order they joined. The first of them takes over from an admin.
  const [next] = group.members.filter(({ id }) => id !== myId);
  if (!next) return "You're the last one here, so the group and its messages are deleted.";
  const isAdmin = group.members.find(({ id }) => id === myId)?.role === "admin";
  return `You won't see its messages any more, and can only come back with a new invite.${
    isAdmin ? ` ${next.display_name} becomes the admin, and invite links stop working.` : ""
  }`;
}

function PeopleDialog({ group, onClose }: { group: Conversation; onClose: () => void }) {
  const me = useMe();
  const client = useQueryClient();
  const router = useRouter();
  // Who is about to go, which can be me.
  const [going, setGoing] = useState<Member>();
  const [state, setState] = useState<"asking" | "busy" | "failed">("asking");
  const mine = group.members.find(({ id }) => id === me.id);
  const count = group.members.length;

  async function confirm(member: Member) {
    setState("busy");
    try {
      await removeFromGroup(group.id, member.id);
    } catch {
      setState("failed");
      // Perhaps I'm not the admin any more.
      void refreshFriends(client);
      return;
    }
    if (member.id === me.id) {
      dropUnsent(client, group.id);
      // If that fails, I may be warned too often after coming back, but never too little.
      await forgetPeople(me.id, group.id).catch(() => {});
      // The group is about to leave the list, so there is nothing to stay for.
      router.replace("/chats");
      void refreshFriends(client);
    } else {
      await refreshFriends(client);
      setGoing(undefined);
    }
  }

  if (going) {
    const isMe = going.id === me.id;
    const [verb, busy] = isMe ? ["Leave", "Leaving"] : ["Remove", "Removing"];
    return (
      <Dialog
        key="ask"
        title={isMe ? `Leave ${group.name}?` : `Remove ${going.display_name}?`}
        text={
          isMe
            ? aboutLeaving(group, me.id)
            : "They can't read what is written from now on. All invite links of this group stop working, so they can't come back with one."
        }
        onClose={() => setGoing(undefined)}
      >
        {state === "failed" && (
          <p role="alert" className="pt-3 text-label text-danger">
            That didn&apos;t work. Check your connection and try again.
          </p>
        )}
        <div className="flex gap-3 pt-6">
          <Button
            variant="secondary"
            onClick={() => setGoing(undefined)}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={() => confirm(going)}
            disabled={state === "busy"}
            className="flex-1"
          >
            {state === "busy" ? busy : verb}
          </Button>
        </div>
      </Dialog>
    );
  }

  function ask(member: Member) {
    setState("asking");
    setGoing(member);
  }

  return (
    <Dialog
      key="people"
      title={group.name ?? ""}
      text={count === 1 ? "Only you are in this group." : `${count} people are in this group.`}
      onClose={onClose}
    >
      <ul
        aria-label="People in this group"
        className="mt-4 flex max-h-80 flex-col gap-1 overflow-y-auto overscroll-contain"
      >
        {group.members.map((member) => (
          <li key={member.id} className="flex min-h-13 items-center gap-3">
            <Avatar id={member.id} name={member.display_name} size="small" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {member.id === me.id ? "You" : member.display_name}
              </span>
              <span className="block truncate text-label text-muted">
                @{member.username}
                {member.role === "admin" && ", admin"}
              </span>
            </span>
            {mine?.role === "admin" && member.id !== me.id && (
              <Button
                variant="secondary"
                size="small"
                aria-label={`Remove ${member.display_name}`}
                onClick={() => ask(member)}
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-3 pt-6">
        {mine && (
          <Button
            variant="secondary"
            size="small"
            onClick={() => ask(mine)}
            className="flex-1"
          >
            Leave group
          </Button>
        )}
        <Button size="small" onClick={onClose} className="flex-1">
          Done
        </Button>
      </div>
    </Dialog>
  );
}

/** The group's name at the top of its chat. The area around it can be clicked too. */
export function GroupName({ group }: { group: Conversation }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <h2 className="text-heading">
        <button
          type="button"
          aria-haspopup="dialog"
          title="People in this group"
          onClick={() => setIsOpen(true)}
          // Stretched over the ring as well, up to the nearest "relative" element.
          className="block max-w-full cursor-pointer truncate text-left after:absolute after:-inset-y-1 after:inset-x-0"
        >
          {group.name}
        </button>
      </h2>
      {isOpen && <PeopleDialog group={group} onClose={() => setIsOpen(false)} />}
    </>
  );
}
