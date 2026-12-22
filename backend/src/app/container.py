from dataclasses import dataclass

from app.config import Settings
from app.infra.storage.base import StorageManager
from app.services.accounts import PasswordHasher, TokenSigner
from app.services.dictionary import DictionaryProvider
from app.services.identity import IdentityVerifier
from app.services.translation import TranslationProvider


@dataclass(frozen=True)
class AppContainer:
    """Hold the settings, storage manager, and providers owned by one application."""

    settings: Settings
    storage: StorageManager
    translator: TranslationProvider
    dictionary: DictionaryProvider
    passwords: PasswordHasher
    token_signer: TokenSigner | None = None
    identities: IdentityVerifier | None = None
