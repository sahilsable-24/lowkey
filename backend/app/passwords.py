"""Rules for new passwords. Keep in step with frontend/lib/password.ts."""

import re

RULES = (
    ("a capital letter", str.isupper),
    ("a small letter", str.islower),
    ("a number", lambda c: c in "0123456789"),
    ("a special character", lambda c: not c.isalnum() and not c.isspace()),
)

# Words people reach for first. "P@ssw0rd1!" counts as "password".
COMMON = frozenset(
    "password passwort pass admin administrator welcome qwerty qwertyuiop asdfgh "
    "asdfghjkl zxcvbnm letmein iloveyou monkey dragon football cricket sunshine "
    "princess login changeme secret test abc abcd lowkey".split()
)
_LOOKALIKES = str.maketrans("@4301!$57", "aaeoiisst")


def problem(password: str) -> str | None:
    """Return what is wrong with a new password, or None if it is fine."""
    missing = [name for name, ok in RULES if not any(ok(c) for c in password)]
    if missing:
        return f"Add {', '.join(missing)}."
    word = re.sub(r"[\W\d_]+$", "", password.lower()).translate(_LOOKALIKES)
    if word in COMMON:
        return "That password is too easy to guess. Try something less common."
    return None
