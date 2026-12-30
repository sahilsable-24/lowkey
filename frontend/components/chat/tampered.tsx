import {
  hasIntruder,
  nameIn,
  titleOf,
  type Conversation,
} from "@/lib/api/conversations";
import { useMe } from "./me";

const style =
  "mx-auto mt-auto max-w-120 shrink-0 px-6 pt-2 pb-5 text-center text-label text-danger md:pb-7";

/** Instead of the message box, when the server may be letting someone read along. */
export function TamperedNotice({ conversation }: { conversation: Conversation }) {
  const me = useMe();
  const strangers = conversation.strangers.map((id) => nameIn(conversation, id));
  if (strangers.length > 0 && !hasIntruder(conversation, me.id)) {
    return (
      <p role="alert" className={style}>
        {strangers.join(", ")} came into this group without a genuine invite. Someone may
        be trying to read along, so sending is off until the admin removes them.
      </p>
    );
  }
  return (
    <p
      role="alert"
      className={style}
    >
      {hasIntruder(conversation, me.id)
        ? "The people in this chat have changed."
        : `The keys of ${titleOf(conversation, me.id)} have changed.`}{" "}
      Someone may be trying to read along, so sending is off. Tell your friend in person or
      on a call.
    </p>
  );
}
