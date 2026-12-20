from app.services.dictionary import DictionaryEntry, Lexeme, Sense


class StubDictionaryProvider:
    """Return a marked placeholder so clients work without a dictionary service."""

    async def lookup(
        self,
        text: str,
        language: str,
        native_language: str | None = None,  # noqa: ARG002 - part of the provider port
    ) -> DictionaryEntry:
        """Describe the text as a placeholder entry in its language."""
        sense = Sense(f"«{text}» [{language}]", examples=(f"An example with «{text}».",))
        return DictionaryEntry(
            headword=text,
            lexemes=(Lexeme("Stub", (sense,)),),
            synonyms=(f"«{text}» synonym 1", f"«{text}» synonym 2"),
        )

    async def close(self) -> None:
        """Release nothing; the stub holds no resources."""
