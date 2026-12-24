// Rules for new passwords. The backend never sees a password, so these are the only checks.

// Words people reach for first. "P@ssw0rd1!" counts as "password".
const common = new Set(
  (
    "password passwort pass admin administrator welcome qwerty qwertyuiop asdfgh " +
    "asdfghjkl zxcvbnm letmein iloveyou monkey dragon football cricket sunshine " +
    "princess login changeme secret test abc abcd lowkey"
  ).split(" "),
);
const lookalikes: Record<string, string> = {
  "@": "a", "4": "a", "3": "e", "0": "o", "1": "i", "!": "i", $: "s", "5": "s", "7": "t",
};

function isCommon(password: string): boolean {
  const word = password
    .toLowerCase()
    .replace(/[^\p{L}]+$/u, "")
    .replace(/[@4301!$57]/g, (char) => lookalikes[char]);
  return common.has(word);
}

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
  if (isCommon(password)) {
    return "That password is too easy to guess. Try something less common.";
  }
}
