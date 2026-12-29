// The safety code of two people. If both see the same one, nobody swapped their keys.

import type { components } from "../api/types";
import { toBytes } from "./encoding";
import type { Me } from "./messages";

type Schemas = components["schemas"];
type Friend = Pick<Schemas["Member"], "id" | "receive_public" | "sign_public">;

/**
 * Six groups of five digits for one person's keys. Each person has their own half: with
 * one number for both, a dishonest server could pick two fake keys that happen to match.
 */
async function halfOf({ id, receive_public, sign_public }: Friend): Promise<string[]> {
  const label = ["lowkey safety code v1", id, receive_public, sign_public].join("|");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", toBytes(label)));
  return Array.from({ length: 6 }, (_, group) => {
    const five = hash.slice(group * 5, group * 5 + 5);
    const number = five.reduce((total, byte) => total * 256 + byte, 0);
    return String(number % 100_000).padStart(5, "0");
  });
}

/**
 * Twelve groups of five digits, the same for both people. My own half comes from the keys
 * on this device, never from the server, or it could hide that it swapped them.
 */
export async function safetyCode(me: Me, friend: Friend): Promise<string[]> {
  const mine = await halfOf({ id: me.id, ...me.keys });
  const theirs = await halfOf(friend);
  // Whoever has the lower half comes first, so both see the same order.
  return mine.join() < theirs.join() ? [...mine, ...theirs] : [...theirs, ...mine];
}
