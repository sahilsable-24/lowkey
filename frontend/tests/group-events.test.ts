import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation } from "../lib/api/conversations";
import { groupEvents } from "../lib/api/group-events";

const at = (minute: number) => `2026-12-30T10:0${minute}:00Z`;
const member = (id: string, minute: number) => ({
  id,
  display_name: id,
  joined_at: at(minute),
});
const group = (type = "group") =>
  ({
    type,
    created_at: at(0),
    members: [
      member("sahil", 0),
      member("meera", 3),
      member("ravi", 1),
      member("asha", 0),
    ],
    former_members: [] as unknown[],
  }) as unknown as Conversation;
const names = (chat: Conversation, myId: string) =>
  groupEvents(chat, myId).map(({ name }) => name);

test("those who made the group see everyone who came later, in order", () => {
  assert.deepEqual(names(group(), "sahil"), ["ravi", "meera"]);
});

test("a newcomer sees themselves first, and nobody from before", () => {
  assert.deepEqual(names(group(), "ravi"), ["You", "meera"]);
  assert.deepEqual(names(group(), "meera"), ["You"]);
});

test("a chat between two people has no such lines", () => {
  assert.deepEqual(names(group("dm"), "sahil"), []);
});

test("those who left are in the right place between those who came", () => {
  const gone = { id: "kiran", display_name: "kiran", left_at: at(2) };
  const chat = { ...group(), former_members: [gone] } as unknown as Conversation;
  const lines = groupEvents(chat, "sahil").map(({ name, what }) => `${name} ${what}`);
  assert.deepEqual(lines, ["ravi joined", "kiran left", "meera joined"]);
});
