import assert from "node:assert/strict";
import { test } from "node:test";
import type { Conversation } from "../lib/api/conversations";
import { joinsIn } from "../lib/api/joins";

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
  }) as unknown as Conversation;
const names = (chat: Conversation, myId: string) =>
  joinsIn(chat, myId).map(({ name }) => name);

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
