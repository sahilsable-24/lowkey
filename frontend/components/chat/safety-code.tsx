"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { tryAgain } from "@/lib/api/client";
import type { Conversation } from "@/lib/api/conversations";
import { safetyCode } from "@/lib/crypto/safety-code";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useMe } from "./me";

type Friend = Conversation["members"][number];

function SafetyCodeDialog({ friend, onClose }: { friend: Friend; onClose: () => void }) {
  const me = useMe();
  const { data, isError } = useQuery({
    // With the keys in it, so that a swapped key shows up as another code at once.
    queryKey: ["safety-code", friend.id, friend.receive_public, friend.sign_public],
    queryFn: () => safetyCode(me, friend),
    staleTime: Infinity,
    // Worked out on this device, so it doesn't need a connection.
    networkMode: "always",
  });
  const name = friend.display_name;
  return (
    <Dialog
      title={`Safety code with ${name}`}
      text={`Compare it with ${name} in person or on a call, not in a message. If you both see the same numbers, nobody swapped your keys. If not, someone may be reading along.`}
      onClose={onClose}
    >
      {isError && (
        <p role="alert" className="pt-6 text-label text-danger">
          {tryAgain}
        </p>
      )}
      {/* Three beside each other, four below each other. The height never jumps. */}
      <ol
        aria-label="Safety code"
        className="mt-6 grid min-h-36 grid-cols-3 gap-y-3 rounded-input bg-surface-2 py-4 text-center text-heading tabular-nums"
      >
        {data?.map((group, index) => (
          <li key={index}>{group}</li>
        ))}
      </ol>
      <Button variant="secondary" onClick={onClose} className="mt-6 w-full">
        Close
      </Button>
    </Dialog>
  );
}

/** The friend's name at the top of a chat. The area around it can be clicked too. */
export function FriendName({ friend }: { friend: Friend }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <h2 className="text-heading">
        <button
          type="button"
          aria-haspopup="dialog"
          title="Safety code"
          onClick={() => setIsOpen(true)}
          // Stretched over the avatar as well, up to the nearest "relative" element.
          className="block max-w-full cursor-pointer truncate text-left after:absolute after:-inset-y-1 after:inset-x-0"
        >
          {friend.display_name}
        </button>
      </h2>
      {isOpen && <SafetyCodeDialog friend={friend} onClose={() => setIsOpen(false)} />}
    </>
  );
}
