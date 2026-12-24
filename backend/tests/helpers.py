import base64
import hashlib

SALT = "AAAAAAAAAAAAAAAAAAAAAA"
# The right shape, but not real keys. The server can't tell, and mustn't need to.
KEYS = {
    "receive_public": "B" + "r" * 86,
    "sign_public": "B" + "s" * 86,
    "locked_by_password": "p" * 600,
    "locked_by_recovery": "q" * 600,
}


def login_code(password: str) -> str:
    """A stand-in for what the browser sends. Real codes take much longer to make."""
    digest = hashlib.sha256(password.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")
