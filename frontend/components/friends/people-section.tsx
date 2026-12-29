import type { ReactNode } from "react";
import { Avatar } from "../chat/avatar";

type Person = { user_id: string; username: string; display_name: string };

/** Nothing at all when it is empty. */
export function PeopleSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode[];
}) {
  if (children.length === 0) return null;
  return (
    <section className="pt-8">
      <h3 className="text-label text-muted">
        {title} · {children.length}
      </h3>
      <ul className="flex flex-col gap-6 pt-5">{children}</ul>
    </section>
  );
}

/** Someone's face and names, with buttons beside them. */
export function PersonRow({
  person,
  detail,
  stacked,
  aside,
  children,
}: {
  person: Person;
  detail?: string;
  /** Puts the buttons below the name on phones. */
  stacked?: boolean;
  /** Stays beside the name on phones. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      className={`flex items-center gap-x-3 gap-y-3 motion-safe:animate-settle ${stacked ? "max-sm:flex-wrap" : ""}`}
    >
      <Avatar id={person.user_id} name={person.display_name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{person.display_name}</p>
        <p className="truncate text-label text-muted">
          @{person.username} {detail}
        </p>
      </div>
      {aside}
      <div
        className={`flex shrink-0 gap-2 ${stacked ? "max-sm:w-full max-sm:pl-15 max-sm:*:flex-1" : ""}`}
      >
        {children}
      </div>
    </li>
  );
}
