// Rules for new passwords. Keep in step with backend/app/passwords.py, which has the final say.
// "Too common" passwords are only checked by the backend.

export const passwordRules = [
  { name: "8 characters", ok: (p: string) => [...p].length >= 8 },
  { name: "a capital letter", ok: (p: string) => /\p{Lu}/u.test(p) },
  { name: "a small letter", ok: (p: string) => /\p{Ll}/u.test(p) },
  { name: "a number", ok: (p: string) => /[0-9]/.test(p) },
  { name: "a special character", ok: (p: string) => /[^\p{L}\p{N}\s]/u.test(p) },
];

export function passwordProblem(password: string): string | undefined {
  const missing = passwordRules.filter((rule) => !rule.ok(password));
  if (missing.length > 0) {
    const names = missing.map((rule) =>
      rule.name === "8 characters" ? "at least 8 characters" : rule.name,
    );
    return `Your password needs ${names.join(", ")}.`;
  }
  if ([...password].length > 128) return "Use 128 characters or fewer.";
}
