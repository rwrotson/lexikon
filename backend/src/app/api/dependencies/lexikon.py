from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Protocol

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.api.dependencies.storage import Storage, acquire
from app.container import AppContainer
from app.infra.storage.base import POSTGRES_ORM
from app.services.accounts import AccountsUnitOfWork, PasswordHasher, TokenSigner
from app.services.dictionary import DictionaryProvider
from app.services.identity import IdentityVerifier
from app.services.reviews import ReviewsUnitOfWork
from app.services.translation import TranslationProvider


class LexikonUnitOfWork(AccountsUnitOfWork, ReviewsUnitOfWork, Protocol):
    """Expose every repository in one request-scoped transaction."""


@asynccontextmanager
async def open_unit_of_work(storage: Storage) -> AsyncIterator[LexikonUnitOfWork]:
    """Open an ORM session for a unit of work."""
    factory = await acquire(storage, POSTGRES_ORM)
    from app.infra.storage.repositories import PostgresUnitOfWork  # noqa: PLC0415 - optional extra

    async with factory() as session:
        yield PostgresUnitOfWork(session)


async def get_unit_of_work(storage: Storage) -> AsyncIterator[LexikonUnitOfWork]:
    """Yield a unit of work backed by a request-scoped ORM session."""
    async with open_unit_of_work(storage) as unit_of_work:
        yield unit_of_work


def get_translator(
    container: Annotated[AppContainer, Depends(get_container)],
) -> TranslationProvider:
    """Return the translation provider created during lifespan."""
    return container.translator


def get_dictionary(
    container: Annotated[AppContainer, Depends(get_container)],
) -> DictionaryProvider:
    """Return the dictionary provider created during lifespan."""
    return container.dictionary


def get_password_hasher(
    container: Annotated[AppContainer, Depends(get_container)],
) -> PasswordHasher:
    """Return the password hasher created during lifespan."""
    return container.passwords


def get_token_signer(
    container: Annotated[AppContainer, Depends(get_container)],
) -> TokenSigner | None:
    """Return the API token signer, or None when no signing key is configured."""
    return container.token_signer


def get_identity_verifier(
    container: Annotated[AppContainer, Depends(get_container)],
) -> IdentityVerifier | None:
    """Return the access token verifier, or None when Keycloak is not configured."""
    return container.identities


# The function scope closes the session before the response is sent; the dependency is cached
# per request, so authentication and the route share one session.
UnitOfWork = Annotated[LexikonUnitOfWork, Depends(get_unit_of_work, scope="function")]
Translator = Annotated[TranslationProvider, Depends(get_translator)]
Dictionary = Annotated[DictionaryProvider, Depends(get_dictionary)]
Passwords = Annotated[PasswordHasher, Depends(get_password_hasher)]
Signer = Annotated[TokenSigner | None, Depends(get_token_signer)]
Identities = Annotated[IdentityVerifier | None, Depends(get_identity_verifier)]
