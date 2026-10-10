from types import TracebackType
from typing import Protocol, Self


class UnitOfWork(Protocol):
    """Manage a transaction whose changes require an explicit commit."""

    async def __aenter__(self) -> Self: ...

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None: ...

    async def commit(self) -> None:
        """Persist changes made in this unit of work."""
        ...
