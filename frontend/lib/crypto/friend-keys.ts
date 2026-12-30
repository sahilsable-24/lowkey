// Remembers who each chat is with, and the public keys of friends, from the first time
// this browser sees them. If the server shows something else later, it may have swapped
// them to read along.

import type { components } from "../api/types";
import { browserTable } from "./browser-storage";

type Friend = Pick<
  components["schemas"]["Member"],
  "id" | "receive_public" | "sign_public"
>;
type PublicKeys = Omit<Friend, "id">;
/** `about` is a friend, a chat or the people in a group. */
export type Row = { myId: string; about: string; value: string };

// Apart from my own keys, because this has to survive logging out. Otherwise a swap
// between two logins would go unnoticed.
// To change the layout, raise the version and carry over what is remembered. A new name
// would make every browser forget, and accept swapped keys as if they were the first.
// ("lowkey-friends" was an earlier layout, given up before anyone else used the app.)
export const remembered = browserTable("lowkey-remembered", "seen", ["myId", "about"]);

/** What was seen the first time. Throws if this browser can't look: nothing is safe then. */
async function firstSeen(myId: string, about: string, value: string): Promise<string> {
  // Looking and saving in one go, so two tabs can't both be first.
  const known: Row | undefined = await remembered("readwrite", (store) => {
    const found = store.get([myId, about]);
    found.addEventListener("success", () => {
      if (!found.result) store.put({ myId, about, value } satisfies Row);
    });
    return found;
  });
  return known?.value ?? value;
}

/**
 * The keys to use for this friend, which are always the remembered ones, and whether the
 * server now shows others.
 */
export async function rememberedKeys(
  myId: string,
  friend: Friend,
): Promise<PublicKeys & { changed: boolean }> {
  const { id, receive_public, sign_public } = friend;
  const value = `${receive_public}|${sign_public}`;
  const known = await firstSeen(myId, `friend ${id}`, value);
  const [receive, sign] = known.split("|");
  return { receive_public: receive, sign_public: sign, changed: known !== value };
}

/**
 * Whether this chat is still with the same friend, or still a group if `friendId` is left
 * out. New keys under a new account would otherwise look like a new friend.
 */
export async function isSameChat(myId: string, chatId: string, friendId = "group") {
  return (await firstSeen(myId, `chat ${chatId}`, friendId)) === friendId;
}
