from app.services.translation import TranslationRequest


class StubTranslationProvider:
    """Return a marked placeholder so clients work without a translation service."""

    async def suggest(self, request: TranslationRequest) -> str:
        """Echo the text with its language pair."""
        return f"«{request.text}» [{request.source_language}→{request.target_language}]"

    async def close(self) -> None:
        """Release nothing; the stub holds no resources."""
