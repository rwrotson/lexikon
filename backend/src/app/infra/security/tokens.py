import base64
import hashlib
import hmac
from uuid import UUID

from pydantic import SecretStr

# Binds signatures to API tokens, so the key cannot sign other kinds of messages by accident.
SIGNATURE_CONTEXT = b"lexikon-api-token:"


class HmacTokenSigner:
    """Sign token identifiers with HMAC-SHA256 under a server-side key."""

    def __init__(self, key: bytes) -> None:
        self._key = key

    def sign(self, token_id: UUID) -> str:
        """Return an unpadded base64url HMAC of the identifier."""
        digest = hmac.new(self._key, SIGNATURE_CONTEXT + token_id.bytes, hashlib.sha256).digest()
        return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()

    def verify(self, token_id: UUID, signature: str) -> bool:
        """Compare signatures in constant time."""
        return hmac.compare_digest(self.sign(token_id).encode(), signature.encode())


def create_token_signer(secret: SecretStr | None) -> HmacTokenSigner | None:
    """Return a signer for the configured key, or None when token signing is not configured."""
    if secret is None:
        return None
    return HmacTokenSigner(secret.get_secret_value().encode())
