// Signed invitations. The server decides who is in a group, so without them it could
// quietly add someone. Now a member has to have signed the invitation, and whoever joins
// signs with its private key, which is only in the link and never reaches the server.

import type { components } from "../api/types";
import { fromText, toText } from "./encoding";
import { signWith, verify, type Me } from "./messages";

export type JoinProof = components["schemas"]["JoinProof"];
type Signer = { id: string; sign_public: string };
type Person = Signer & { receive_public: string };

const curve = { name: "ECDSA", namedCurve: "P-256" };

const invitationText = (groupId: string, inviterId: string, invitePublic: string) =>
  ["lowkey invite v1", groupId, inviterId, invitePublic].join("|");

const joinText = (groupId: string, invitePublic: string, one: Person, nonce: string) =>
  [
    "lowkey join v1",
    groupId,
    invitePublic,
    one.id,
    one.receive_public,
    one.sign_public,
    nonce,
  ].join("|");

/** `secret` goes into the link, the rest to the server. */
export async function newInvitation(groupId: string, me: Me) {
  const pair = await crypto.subtle.generateKey(curve, true, ["sign", "verify"]);
  const sign_public = toText(await crypto.subtle.exportKey("raw", pair.publicKey));
  const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const signature = await signWith(
    me.keys.signPrivate,
    invitationText(groupId, me.id, sign_public),
  );
  return { secret: d!, sign_public, signature };
}

/** Signs that I join this group. Throws if the secret doesn't belong to the invitation. */
export async function acceptInvitation(
  secret: string,
  invitePublic: string,
  groupId: string,
  me: Me,
) {
  // The point on the curve: a 4, then 32 bytes for x and 32 for y.
  const point = fromText(invitePublic);
  const [x, y] = [toText(point.slice(1, 33)), toText(point.slice(33))];
  const jwk = { kty: "EC", crv: "P-256", x, y, d: secret };
  const key = await crypto.subtle.importKey("jwk", jwk, curve, false, ["sign"]);
  const nonce = toText(crypto.getRandomValues(new Uint8Array(12)));
  const { receive_public, sign_public } = me.keys;
  const mine = { id: me.id, receive_public, sign_public };
  const text = joinText(groupId, invitePublic, mine, nonce);
  const signature = await signWith(key, text);
  await verify({ sign_public: invitePublic }, signature, text);
  return { nonce, signature };
}

/** Whether `inviter` really invited, and `person` really had the link. */
export async function isGenuine(
  proof: JoinProof,
  groupId: string,
  inviter: Signer,
  person: Person,
): Promise<boolean> {
  const { invited_by, invite_public, invite_signature, nonce, signature } = proof;
  if (invited_by !== inviter.id) return false;
  try {
    const invitation = invitationText(groupId, inviter.id, invite_public);
    await verify(inviter, invite_signature, invitation);
    const joining = joinText(groupId, invite_public, person, nonce);
    await verify({ sign_public: invite_public }, signature, joining);
    return true;
  } catch {
    return false;
  }
}
