"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { tryAgain } from "@/lib/api/client";
import { GroupRefused } from "@/lib/api/groups";
import {
  InviteGone,
  joinGroup,
  LoggedOut,
  lookAtInvite,
  type InvitePreview,
} from "@/lib/api/invites";
import { forgetInvite, pendingInvite, rememberInvite } from "@/lib/api/pending-invite";
import { KeyIcon } from "../brand/key-icon";
import { turnRing } from "../chat/motion";
import { Button, ButtonLink } from "../ui/button";

type View =
  | { kind: "loading" | "logged-out" | "gone" }
  | { kind: "failed"; message: string }
  | { kind: "invited"; group: InvitePreview };

/** From the address, which is cleaned so the link doesn't stay in the browser's history. */
function takeInvite(): string | null {
  const token = location.hash.slice(1).trim();
  if (token) {
    rememberInvite(token);
    history.replaceState(null, "", location.pathname);
  }
  return pendingInvite();
}

function explain(problem: unknown): View {
  if (problem instanceof LoggedOut) return { kind: "logged-out" };
  if (problem instanceof InviteGone) {
    forgetInvite();
    return { kind: "gone" };
  }
  return {
    kind: "failed",
    message: problem instanceof GroupRefused ? problem.message : tryAgain,
  };
}

export function JoinGroup() {
  const router = useRouter();
  const key = useRef<HTMLSpanElement>(null);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string>();
  // Goes up to look again.
  const [look, setLook] = useState(0);

  useEffect(() => {
    let ignore = false;
    async function open() {
      const token = takeInvite();
      if (!token) throw new InviteGone();
      const group = await lookAtInvite(token);
      if (ignore) return;
      if (group.conversation_id === null) return setView({ kind: "invited", group });
      // Already in it.
      forgetInvite();
      router.replace(`/chats/${group.conversation_id}`);
    }
    open().catch((problem) => {
      if (!ignore) setView(explain(problem));
    });
    // Another link was pasted while this page is open.
    const again = () => {
      if (location.hash) setLook((count) => count + 1);
    };
    window.addEventListener("hashchange", again);
    return () => {
      ignore = true;
      window.removeEventListener("hashchange", again);
    };
  }, [router, look]);

  async function join(group: InvitePreview) {
    const secret = pendingInvite();
    if (!secret) return setView({ kind: "gone" });
    setError(undefined);
    setJoining(true);
    try {
      const chatId = await joinGroup(secret, group);
      forgetInvite();
      await turnRing(key.current);
      router.replace(`/chats/${chatId}`);
    } catch (problem) {
      setJoining(false);
      const next = explain(problem);
      // The invite stays in view, for example when only the connection failed.
      if (next.kind === "failed") setError(next.message);
      else setView(next);
    }
  }

  if (view.kind === "loading") return null;

  let title: string;
  let text: ReactNode;
  let buttons: ReactNode;
  if (view.kind === "invited") {
    const { group } = view;
    const { group_name, member_count } = group;
    title = `Join ${group_name}?`;
    text = `${member_count === 1 ? "1 person is" : `${member_count} people are`} in this group. You'll see what is written from now on, not older messages.`;
    buttons = (
      <>
        <Button onClick={() => join(group)} disabled={joining}>
          {joining ? "Joining" : "Join group"}
        </Button>
        {!joining && (
          <ButtonLink href="/chats" variant="secondary" onClick={forgetInvite}>
            Not now
          </ButtonLink>
        )}
      </>
    );
  } else if (view.kind === "logged-out") {
    title = "Someone handed you a key";
    text = "It opens a group on LowKey. Log in or create an account to see which one.";
    buttons = (
      <>
        <ButtonLink href="/signup">Create account</ButtonLink>
        <ButtonLink href="/login" variant="secondary">
          Log in
        </ButtonLink>
      </>
    );
  } else if (view.kind === "failed") {
    title = "Couldn't open your invite";
    text = view.message;
    buttons = <Button onClick={() => setLook(look + 1)}>Try again</Button>;
  } else {
    title = "This key doesn't work any more";
    text = "It ran out, was cancelled, or the link wasn't copied completely. Ask for a new one.";
    buttons = (
      <ButtonLink href="/chats" variant="secondary">
        Go to your chats
      </ButtonLink>
    );
  }

  return (
    <div className="flex w-full max-w-[380px] flex-col items-center text-center motion-safe:animate-settle">
      <span
        className={`flex size-18 items-center justify-center rounded-card bg-surface-2 ${view.kind === "gone" ? "text-muted" : ""}`}
      >
        <span ref={key}>
          <KeyIcon className="size-9" />
        </span>
      </span>
      <div role="status">
        <h1 className="pt-8 text-title wrap-anywhere">{title}</h1>
        <p className="pt-3 text-muted">{text}</p>
      </div>
      {error && (
        <p role="alert" className="pt-4 text-label text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-3 pt-8">{buttons}</div>
    </div>
  );
}
