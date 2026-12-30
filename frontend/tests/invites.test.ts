import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteLink, timeLeft } from "../lib/api/invites";

test("the secret is in the part of the link that browsers don't send", () => {
  const link = new URL(inviteLink("https://lowkey.example", "s3cret-_token"));
  assert.equal(link.hash, "#s3cret-_token");
  assert.equal(link.pathname + link.search, "/join");
});

test("how long a link still works", () => {
  const minute = 60_000;
  const left = (ms: number) => timeLeft(new Date(ms).toISOString(), 0);
  assert.equal(left(60 * minute - 500), "60 minutes");
  assert.equal(left(24 * 60 * minute - 500), "24 hours");
  assert.equal(left(7 * 24 * 60 * minute - 500), "7 days");
  assert.equal(left(minute), "1 minute");
  assert.equal(left(-minute), "1 minute");
});
