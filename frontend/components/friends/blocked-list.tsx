"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { tryAgain } from "@/lib/api/client";
import { blockedQuery, unblockPerson, type BlockedPerson } from "@/lib/api/blocks";
import { refreshFriends } from "@/lib/api/friend-requests";
import { Button } from "../ui/button";
import { PeopleSection, PersonRow } from "./people-section";

/** Everyone I blocked. Unblocking doesn't ask first, because it is easily undone. */
export function BlockedList({ onUnblocked }: { onUnblocked: () => void }) {
  const client = useQueryClient();
  const { data, isError } = useQuery(blockedQuery);
  // Those being unblocked right now.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [unblocked, setUnblocked] = useState<string>();
  const [failed, setFailed] = useState(false);

  async function unblock(person: BlockedPerson) {
    setFailed(false);
    setUnblocked(undefined);
    setBusy((ids) => new Set(ids).add(person.user_id));
    try {
      await unblockPerson(person);
      await refreshFriends(client);
      setUnblocked(person.display_name);
      // The button is gone, so the keyboard needs a new place to continue from.
      onUnblocked();
    } catch {
      setFailed(true);
    }
    setBusy((ids) => new Set([...ids].filter((id) => id !== person.user_id)));
  }

  return (
    <>
      <PeopleSection title="Blocked">
        {(data ?? []).map((person) => (
          <PersonRow key={person.user_id} person={person}>
            <Button
              size="small"
              variant="secondary"
              disabled={busy.has(person.user_id)}
              aria-label={`Unblock ${person.display_name}`}
              onClick={() => unblock(person)}
            >
              Unblock
            </Button>
          </PersonRow>
        ))}
      </PeopleSection>
      {/* Always here, or screen readers may miss the text that appears in it. */}
      <p role="status" className="text-label text-muted not-empty:pt-5">
        {unblocked && `${unblocked} is unblocked.`}
      </p>
      {(failed || (isError && !data)) && (
        <p role="alert" className="pt-5 text-label text-danger">
          {failed ? tryAgain : "Couldn't load the people you blocked."}
        </p>
      )}
    </>
  );
}
