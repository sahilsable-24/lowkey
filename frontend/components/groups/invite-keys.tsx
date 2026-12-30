"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { tryAgain } from "@/lib/api/client";
import type { Conversation } from "@/lib/api/conversations";
import { GroupRefused, mostMembers } from "@/lib/api/groups";
import {
  cancelInvite,
  createInvite,
  inviteLink,
  invitesQuery,
  timeLeft,
  type Invite,
  type NewInvite,
} from "@/lib/api/invites";
import { useKeyTurn } from "../chat/motion";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

const durations: { value: NewInvite["lasts"]; label: string }[] = [
  { value: "1h", label: "1 hour" },
  { value: "1d", label: "1 day" },
  { value: "7d", label: "7 days" },
];
const amounts = [1, 5, 10, mostMembers - 1].map((value) => ({
  value,
  label: String(value),
}));

function KeyIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="size-5 fill-none stroke-current stroke-[1.5]"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="5.5" cy="10" r="3.5" />
      <path d="M9 10h9v3M14.5 10v2.5" />
    </svg>
  );
}

/** A few answers beside each other, of which one is chosen. */
function Choices<Value extends string | number>({
  legend,
  options,
  chosen,
  disabled,
  onChoose,
}: {
  legend: string;
  options: { value: Value; label: string }[];
  chosen: Value;
  disabled: boolean;
  onChoose: (value: Value) => void;
}) {
  return (
    <fieldset disabled={disabled} className="pt-5">
      <legend className="float-left pb-2 text-label text-muted">{legend}</legend>
      <div className="clear-both flex rounded-full bg-surface-2 p-1">
        {options.map(({ value, label }) => (
          <label
            key={value}
            className="relative flex h-9 flex-1 cursor-pointer items-center justify-center rounded-full text-label font-medium text-muted transition-colors duration-150 has-checked:bg-line has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-foreground"
          >
            <input
              type="radio"
              name={legend}
              className="sr-only"
              checked={value === chosen}
              onChange={() => onChoose(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A link that was made earlier. It can't be shown again, only cancelled. */
function InviteRow({
  invite,
  now,
  onCancel,
}: {
  invite: Invite;
  now: number;
  onCancel: () => Promise<void>;
}) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return (
    <li className="flex items-center gap-3 py-1">
      <span className="min-w-0 flex-1 text-label">
        <span className="block">
          {invite.uses} of {invite.max_uses} used
        </span>
        <span
          role={state === "failed" ? "alert" : undefined}
          className={`block ${state === "failed" ? "text-danger" : "text-muted"}`}
        >
          {state === "failed"
            ? "Couldn't cancel it. Try again."
            : `${timeLeft(invite.expires_at, now)} left`}
        </span>
      </span>
      <Button
        variant="secondary"
        size="small"
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          onCancel().catch(() => setState("failed"));
        }}
      >
        Cancel key
      </Button>
    </li>
  );
}

function InviteDialog({
  group,
  onClose,
}: {
  group: Conversation;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const query = invitesQuery(group.id);
  const { data: invites, isError, dataUpdatedAt } = useQuery(query);
  const [lasts, setLasts] = useState<NewInvite["lasts"]>("1d");
  const [maxUses, setMaxUses] = useState(5);
  const [made, setMade] = useState<{ id: string; link: string }>();
  const [making, setMaking] = useState(false);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const [error, setError] = useState<string>();
  const icon = useRef<HTMLSpanElement>(null);
  useKeyTurn(icon, made?.id);
  const isFull = group.members.length >= mostMembers;

  async function make() {
    setError(undefined);
    setMaking(true);
    try {
      const { id, token } = await createInvite(group.id, { lasts, max_uses: maxUses });
      setMade({ id, link: inviteLink(location.origin, token) });
      setCopy("idle");
      void client.invalidateQueries({ queryKey: query.queryKey });
    } catch (problem) {
      setError(problem instanceof GroupRefused ? problem.message : tryAgain);
    }
    setMaking(false);
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  }

  async function cancel(id: string) {
    await cancelInvite(group.id, id);
    // Handing it over would be pointless now.
    setMade((one) => (one?.id === id ? undefined : one));
    await client.invalidateQueries({ queryKey: query.queryKey });
  }

  return (
    <Dialog
      title="Hand over a key"
      text={`Anyone with this link can join ${group.name}, until the key runs out.`}
      onClose={onClose}
    >
      <div
        className={`mt-5 flex min-h-13 items-center gap-3 rounded-input border border-line bg-background px-4 py-3 text-label ${made ? "" : "text-muted"}`}
      >
        <span ref={icon} className="shrink-0">
          <KeyIcon />
        </span>
        <span className={`min-w-0 ${made ? "break-all select-all" : ""}`}>
          {made?.link ?? "Your key appears here"}
        </span>
      </div>
      {!made && (
        <>
          <Choices
            legend="Works for"
            options={durations}
            chosen={lasts}
            disabled={making}
            onChoose={setLasts}
          />
          <Choices
            legend="How many people can use it"
            options={amounts}
            chosen={maxUses}
            disabled={making}
            onChoose={setMaxUses}
          />
        </>
      )}
      <p role="status" className="pt-3 text-label text-muted empty:hidden">
        {made
          ? copy === "failed"
            ? "Couldn't copy it. Select the link and copy it yourself."
            : copy === "done"
              ? "Copied. Send it to the people you want in the group."
              : "Copy it now. It won't be shown again."
          : isFull && `The ring is full. A group has at most ${mostMembers} people.`}
      </p>
      {error && (
        <p role="alert" className="pt-3 text-label text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-3 pt-5">
        <Button variant="secondary" size="small" onClick={onClose} className="flex-1">
          Close
        </Button>
        <Button
          size="small"
          disabled={making || (isFull && !made)}
          onClick={() => (made ? copyLink(made.link) : make())}
          className="flex-1"
        >
          {made ? (copy === "done" ? "Copied" : "Copy key") : making ? "Making" : "Make a key"}
        </Button>
      </div>
      {isError && !invites && (
        <p role="alert" className="pt-5 text-label text-danger">
          The keys you made before couldn&apos;t be loaded.
        </p>
      )}
      {invites && invites.length > 0 && (
        <section className="mt-6 border-t border-divider pt-4">
          <h3 className="pb-1 text-label text-muted">Keys that still work</h3>
          <ul className="flex max-h-44 flex-col overflow-y-auto overscroll-contain">
            {invites.map((invite) => (
              <InviteRow
                key={invite.id}
                invite={invite}
                now={dataUpdatedAt}
                onCancel={() => cancel(invite.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

/** At the top of a group, for its admin. */
export function InviteButton({ group }: { group: Conversation }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        className="ml-auto shrink-0 gap-2"
      >
        <KeyIcon />
        Invite
      </Button>
      {isOpen && <InviteDialog group={group} onClose={() => setIsOpen(false)} />}
    </>
  );
}
