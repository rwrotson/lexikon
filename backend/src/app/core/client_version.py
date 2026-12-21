import re

from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.problems import problem_response

CLIENT_HEADER = "x-lexikon-client"
EXEMPT_ROUTES = frozenset({"/live", "/ready", "/metrics"})
_VERSION = re.compile(r"^\d+(\.\d+)*$")


def parse_version(value: str) -> tuple[int, ...] | None:
    """Parse dotted numbers such as `1.10.0`; None when the text is not a version."""
    text = value.strip()
    return tuple(int(part) for part in text.split(".")) if _VERSION.match(text) else None


def is_older(version: tuple[int, ...], minimum: tuple[int, ...]) -> bool:
    """Compare versions numerically, treating missing parts as zero."""
    width = max(len(version), len(minimum))
    pad = (0,) * width
    return (version + pad)[:width] < (minimum + pad)[:width]


class ClientVersionMiddleware:
    """Reject macOS clients older than the configured minimum with 426 Upgrade Required."""

    def __init__(self, app: ASGIApp, minimum: str = "") -> None:
        self.app = app
        self.minimum = minimum
        self.parsed = parse_version(minimum) if minimum else None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Check the `X-Lexikon-Client` header; requests without it pass."""
        if scope["type"] != "http" or self.parsed is None or scope["path"] in EXEMPT_ROUTES:
            await self.app(scope, receive, send)
            return
        reported = Headers(scope=scope).get(CLIENT_HEADER)
        if reported is None:
            await self.app(scope, receive, send)
            return
        version = parse_version(reported)
        if version is not None and not is_older(version, self.parsed):
            await self.app(scope, receive, send)
            return
        message = (
            f"Lexikon for macOS {reported.strip()} is outdated. Update to {self.minimum} or later."
        )
        response = problem_response(
            426, detail=message, instance=scope["path"], min_version=self.minimum
        )
        await response(scope, receive, send)
