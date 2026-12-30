import assert from "node:assert/strict";
import { test } from "node:test";
import { chatKeysQuery } from "../lib/api/chat-keys";
import { friendIn, type Conversation } from "../lib/api/conversations";
import type { Me } from "../lib/crypto/messages";

const chat = (type: string, ...ids: string[]) =>
  ({ id: "chat", type, members: ids.map((id) => ({ id })), former_members: [], strangers: [] }) as unknown as Conversation;

test("a friend is only named when it is really just the two of us", () => {
  assert.equal(friendIn(chat("dm", "me", "asha"), "me")?.id, "asha");
  assert.equal(friendIn(chat("dm", "asha", "me"), "me")?.id, "asha");
  assert.equal(friendIn(chat("dm", "me"), "me"), undefined);
  assert.equal(friendIn(chat("dm", "me", "asha", "stranger"), "me"), undefined);
  assert.equal(friendIn(chat("dm", "asha", "stranger"), "me"), undefined);
  assert.equal(friendIn(chat("group", "me", "asha"), "me"), undefined);
});

test("no key is fetched or made for a private chat with the wrong people", async (t) => {
  const fetched = t.mock.method(globalThis, "fetch", async () => new Response("[]"));
  const fetchKeys = (one: Conversation) =>
    (chatKeysQuery(one, { id: "me" } as Me).queryFn as () => Promise<unknown>)();
  for (const people of [["me", "asha", "stranger"], ["asha", "stranger"], ["asha"], []]) {
    await assert.rejects(fetchKeys(chat("dm", ...people)), /Wrong people/);
  }
  const replaced = { ...chat("dm", "me", "new account"), replaced: true };
  await assert.rejects(fetchKeys(replaced), /Wrong people/);
  assert.equal(fetched.mock.callCount(), 0);
});
