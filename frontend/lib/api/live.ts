// The live connection to the server, which lets new messages arrive without asking.

import { io, type Socket } from "socket.io-client";
import { renewLogin } from "./client";
import type { components } from "./types";

// Not part of the generated API types: keep in step with the backend's events.
export type MessageRead = {
  conversation_id: string;
  user_id: string;
  message_id: string;
};
export type Typing = { conversation_id: string; user_id: string; typing: boolean };
export type Presence = { user_id: string; online: boolean };
type ServerEvents = {
  "message:new": (message: components["schemas"]["MessageOut"]) => void;
  /** The message as it is now, without its content. */
  "message:deleted": (message: components["schemas"]["MessageOut"]) => void;
  "message:read": (read: MessageRead) => void;
  typing: (typing: Typing) => void;
  /** Someone I share a chat with came or left. */
  presence: (presence: Presence) => void;
  /** My requests or chats changed. Fetch them again. */
  "friends:changed": () => void;
};
type BrowserEvents = {
  typing: (signal: Omit<Typing, "user_id">) => void;
};
export type LiveConnection = Socket<ServerEvents, BrowserEvents>;

/**
 * Opens the connection and keeps it open. Anything sent while it was down is missed, so
 * fetch again on every "connect". Call `close` when finished.
 */
export function openLiveConnection(onLoggedOut: () => void): {
  socket: LiveConnection;
  close: () => void;
} {
  const socket: LiveConnection = io({
    path: "/api/socket.io",
    // The website removes slashes from the end of addresses.
    addTrailingSlash: false,
    // Some networks block WebSockets; polling is the slower fallback.
    transports: ["websocket", "polling"],
    tryAllTransports: true,
  });
  let closed = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The server ends the connection when the login pass runs out, and refuses a new one
  // until it is renewed. Being logged out looks the same, and then renewing fails.
  async function renewAndReconnect() {
    try {
      const loggedIn = await renewLogin();
      if (closed) return;
      if (loggedIn) socket.connect();
      else onLoggedOut();
    } catch {
      // The server can't be reached, which must not log anyone out.
      if (!closed) recover();
    }
  }

  /** At once the first time, then with longer and longer pauses, up to 30 seconds. */
  function recover() {
    const wait = failures === 0 ? 0 : Math.min(1000 * 2 ** (failures - 1), 30_000);
    failures += 1;
    clearTimeout(timer);
    timer = setTimeout(renewAndReconnect, wait);
  }

  socket.on("connect", () => {
    failures = 0;
  });
  // After a network problem `active` is true and the library reconnects by itself.
  socket.on("disconnect", () => {
    if (!closed && !socket.active) recover();
  });
  socket.on("connect_error", () => {
    if (!closed && !socket.active) recover();
  });

  return {
    socket,
    close() {
      closed = true;
      clearTimeout(timer);
      socket.disconnect();
    },
  };
}
