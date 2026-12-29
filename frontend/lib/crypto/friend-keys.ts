// Remembers the public keys of friends from the first time this browser sees them. If the
// server shows different ones later, it may have swapped them to read along.

import type { components } from "../api/types";
import { browserTable } from "./browser-storage";

type Friend = Pick<
  components["schemas"]["Member"],
  "id" | "receive_public" | "sign_public"
>;
type PublicKeys = Omit<Friend, "id">;
type Row = PublicKeys & { myId: string; friendId: string };

// Apart from my own keys, because this has to survive logging out. Otherwise a swap
// between two logins would go unnoticed.
const run = browserTable("lowkey-friends", "friend-keys", ["myId", "friendId"]);

/**
 * The keys to use for this friend, which are always the remembered ones, and whether the
 * server now shows others. Throws if this browser can't look, and then nothing is safe.
 */
export async function rememberedKeys(
  myId: string,
  friend: Friend,
): Promise<PublicKeys & { changed: boolean }> {
  const { id: friendId, receive_public, sign_public } = friend;
  // Looking and saving in one go, so two tabs can't both be first.
  const known: Row | undefined = await run("readwrite", (store) => {
    const found = store.get([myId, friendId]);
    found.addEventListener("success", () => {
      if (found.result) return;
      store.put({ myId, friendId, receive_public, sign_public } satisfies Row);
    });
    return found;
  });
  if (!known) return { receive_public, sign_public, changed: false };
  return {
    receive_public: known.receive_public,
    sign_public: known.sign_public,
    changed:
      known.receive_public !== receive_public || known.sign_public !== sign_public,
  };
}
