"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { tryAgain } from "@/lib/api/client";
import { conversationsQuery, friendIn, isTampered } from "@/lib/api/conversations";
import { refreshFriends } from "@/lib/api/friend-requests";
import { createGroup, GroupRefused, mostMembers } from "@/lib/api/groups";
import { Avatar } from "../chat/avatar";
import { useMe } from "../chat/me";
import { turnRing } from "../chat/motion";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { KeyRing } from "./key-ring";

type Friend = { id: string; display_name: string; username: string };

/** People I can write to right now, by name. */
function useFriends(): { friends?: Friend[]; failed: boolean } {
  const me = useMe();
  const { data, isError } = useQuery(conversationsQuery);
  const friends = data
    ?.filter((chat) => chat.can_send && !isTampered(chat, me.id))
    .flatMap((chat) => friendIn(chat, me.id) ?? [])
    .sort((one, other) => one.display_name.localeCompare(other.display_name));
  return { friends, failed: isError && !data };
}

/** Picking someone moves their face from here to the ring, and leaves an empty place. */
function FriendRow({
  friend,
  picked,
  disabled,
  onToggle,
}: {
  friend: Friend;
  picked: boolean;
  disabled: boolean;
  onToggle: (face: DOMRect) => void;
}) {
  const place = useRef<HTMLSpanElement>(null);
  return (
    <li>
      {/* "relative" keeps the hidden checkbox here, or focusing it scrolls the whole box. */}
      <label
        className={`relative flex items-center gap-3 rounded-input px-2 py-1.5 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-foreground ${
          disabled ? "opacity-40" : "cursor-pointer hover:bg-surface-2"
        }`}
      >
        <input
          type="checkbox"
          className="sr-only"
          checked={picked}
          disabled={disabled}
          onChange={() => onToggle(place.current!.getBoundingClientRect())}
        />
        <span
          ref={place}
          className="relative size-10 shrink-0 rounded-[11px] border-2 border-dashed border-line"
        >
          <span
            className={`absolute -inset-0.5 ${
              picked
                ? "scale-50 opacity-0"
                : "transition duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none"
            }`}
          >
            <Avatar id={friend.id} name={friend.display_name} size="small" />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate font-medium transition-colors duration-200 ${picked ? "text-muted" : ""}`}
          >
            {friend.display_name}
          </span>
          <span className="block truncate text-label text-muted">
            {picked ? "On the ring" : `@${friend.username}`}
          </span>
        </span>
      </label>
    </li>
  );
}

export function CreateGroupDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const client = useQueryClient();
  const router = useRouter();
  const { friends, failed } = useFriends();
  const ring = useRef<HTMLDivElement>(null);
  const origins = useRef(new Map<string, DOMRect>());
  const [name, setName] = useState("");
  // In the order they were picked, which is their order on the ring.
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();

  // Someone may leave the list while this is open, for example by blocking me.
  const picked = pickedIds.flatMap((id) => friends?.find((one) => one.id === id) ?? []);
  const isFull = picked.length + 1 >= mostMembers;
  const hasName = name.trim() !== "";
  const complete = hasName && picked.length > 0;
  /** Why the button can't be used yet. */
  const missing = hasName
    ? "Pick at least one friend."
    : picked.length > 0
      ? "Give the group a name, in the middle of the ring."
      : "Give the group a name and pick at least one friend.";

  function toggle(id: string, face: DOMRect) {
    setError(undefined);
    if (!pickedIds.includes(id)) origins.current.set(id, face);
    setPickedIds((ids) =>
      ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id],
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (creating || !complete) return;
    setError(undefined);
    setCreating(true);
    try {
      const chatId = await createGroup(name.trim(), picked.map(({ id }) => id));
      // The list is fetched meanwhile, so that the group is known when it opens.
      await Promise.all([refreshFriends(client), turnRing(ring.current)]);
      router.push(`/chats/${chatId}`);
      onClose();
    } catch (problem) {
      setError(problem instanceof GroupRefused ? problem.message : tryAgain);
      setCreating(false);
      // Whoever can't be added any more leaves the ring.
      void refreshFriends(client);
    }
  }

  return (
    <Dialog
      title="Create a group"
      text="Everyone on the ring gets a key to this chat."
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="pt-5">
          <KeyRing
            ref={ring}
            people={[me, ...picked]}
            complete={complete}
            origins={origins}
          >
            <textarea
              value={name}
              onChange={(event) => {
                setName(event.target.value.replaceAll("\n", " "));
                setError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              rows={1}
              maxLength={64}
              placeholder="Name it"
              aria-label="Group name"
              autoComplete="off"
              enterKeyHint="done"
              // Long names get smaller, so that they still fit in the ring.
              className={`field-sizing-content max-h-30 w-full resize-none rounded-input bg-transparent px-1 py-2 text-center outline-none wrap-anywhere placeholder:text-muted ${
                name.length > 24 ? "text-label" : "text-heading"
              }`}
            />
          </KeyRing>
        </div>
        {friends?.length === 0 ? (
          <p className="pt-5 text-center text-label text-muted">
            Add a friend by username first. Then you can start a group together.
          </p>
        ) : (
          <ul
            aria-label="Friends"
            className="-mx-2 mt-4 flex max-h-52 flex-col overflow-y-auto overscroll-contain"
          >
            {friends?.map((friend) => {
              const isPicked = pickedIds.includes(friend.id);
              return (
                <FriendRow
                  key={friend.id}
                  friend={friend}
                  picked={isPicked}
                  disabled={creating || (isFull && !isPicked)}
                  onToggle={(face) => toggle(friend.id, face)}
                />
              );
            })}
          </ul>
        )}
        {failed && (
          <p role="alert" className="pt-3 text-label text-danger">
            Your friends couldn&apos;t be loaded. Refresh the page and try again.
          </p>
        )}
        {friends && friends.length > 0 && !complete && (
          <p className="pt-3 text-label text-muted">{missing}</p>
        )}
        {isFull && (
          <p role="status" className="pt-3 text-label text-muted">
            The ring is full. A group has at most {mostMembers} people.
          </p>
        )}
        {error && (
          <p role="alert" className="pt-3 text-label text-danger">
            {error}
          </p>
        )}
        <div className="flex gap-3 pt-5">
          <Button variant="secondary" size="small" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button
            type="submit"
            size="small"
            disabled={creating || !complete}
            className="flex-1"
          >
            {creating ? "Creating" : "Create group"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
