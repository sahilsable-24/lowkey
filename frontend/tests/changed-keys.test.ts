import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { friendIn, isTampered, withRememberedKeys } from "../lib/api/conversations";
import { deviceOwner, clearDeviceKeys, saveDeviceKeys } from "../lib/crypto/device-keys";
import type { MyKeys } from "../lib/crypto/keys";

type Chats = Parameters<typeof withRememberedKeys>[0];
const person = (id: string, receive_public = "real") => ({
  id,
  display_name: id,
  receive_public,
  sign_public: "real",
});
const chats = (...members: ReturnType<typeof person>[]) =>
  [{ id: "chat", type: "dm", members, former_members: [], strangers: [] }] as unknown as Chats;
const look = async (list: Chats) => (await withRememberedKeys(list, "me"))[0];

test("a chat keeps using the first keys, and notices a swap", async () => {
  assert.equal(isTampered(await look(chats(person("me"), person("asha"))), "me"), false);

  const swapped = chats(person("me"), person("asha", "fake"));
  const later = await look(swapped);
  assert.equal(isTampered(later, "me"), true);
  assert.equal(later.members[1].receive_public, "real");
  assert.equal(later.members[1].display_name, "asha");
});

test("a friend can't be replaced by a new account, or the chat turned into a group", async () => {
  const real = chats(person("me"), person("asha"));
  await look(real);
  const impostor = await look(chats(person("me"), person("new account", "fake")));
  assert.equal(isTampered(impostor, "me"), true);
  assert.equal(friendIn(impostor, "me"), undefined);
  const group = await look(real.map((chat) => ({ ...chat, type: "group" })));
  assert.equal(isTampered(group, "me"), true);
  // Nothing about the real chat was forgotten, also after she deletes her account.
  assert.equal(isTampered(await look(real), "me"), false);
  assert.equal(isTampered(await look(chats(person("me"))), "me"), false);
});

test("this browser knows who is logged in", async () => {
  assert.equal(await deviceOwner(), undefined);
  await saveDeviceKeys("sahil", {} as MyKeys);
  await saveDeviceKeys("asha", {} as MyKeys);
  assert.equal(await deviceOwner(), "asha");
  await clearDeviceKeys();
  assert.equal(await deviceOwner(), undefined);
});
