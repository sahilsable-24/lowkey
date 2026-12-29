import {
  avatarIdOf,
  lastFromOthers,
  titleOf,
  type Conversation,
} from "@/lib/api/conversations";
import { GroupAvatar } from "../groups/group-avatar";
import { Avatar } from "./avatar";
import { useMe } from "./me";

/** The other person's letter, or a ring for a group. Turns when someone writes. */
export function ChatAvatar({
  conversation,
  size,
}: {
  conversation: Conversation;
  size?: "small" | "medium";
}) {
  const me = useMe();
  const turnOn = lastFromOthers(conversation, me.id);
  if (conversation.type === "group") {
    // Those who are here come first, because a big group doesn't fit on the ring.
    const members = conversation.members
      .map(({ id, online }) => ({ id, here: online || id === me.id }))
      .sort((one, other) => Number(other.here) - Number(one.here));
    return <GroupAvatar members={members} size={size} turnOn={turnOn} />;
  }
  return (
    <Avatar
      id={avatarIdOf(conversation, me.id)}
      name={titleOf(conversation, me.id)}
      size={size}
      turnOn={turnOn}
    />
  );
}
