from dataclasses import dataclass

from app.config import Settings
from app.infra.storage.base import StorageManager
from app.services.translation import TranslationProvider


@dataclass(frozen=True)
class AppContainer:
    """Hold the settings, storage manager, and translator owned by one application."""

    settings: Settings
    storage: StorageManager
    translator: TranslationProvider
