import { passwordRules } from "@/lib/password";

/** Ticks off each password rule as it is met. */
export function PasswordChecklist({ password }: { password: string }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-label">
      {passwordRules.map((rule) => {
        const met = rule.ok(password);
        return (
          <li
            key={rule.name}
            className={`flex items-center gap-2 transition-colors duration-150 ${met ? "text-foreground" : "text-muted"}`}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0"
              aria-hidden="true"
            >
              {met ? <path d="M2 6.5 4.75 9 10 3.5" /> : <circle cx="6" cy="6" r="1" />}
            </svg>
            <span className="first-letter:uppercase">
              {rule.name}
              <span className="sr-only">{met ? ", done" : ", needed"}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
