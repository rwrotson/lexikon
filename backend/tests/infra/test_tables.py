from app.infra.storage.models import Base
from app.infra.storage.tables import WORD_TEXT_UNIQUE_INDEX, WordRow


def test_word_text_is_unique_per_user_and_language_ignoring_case() -> None:
    table = Base.metadata.tables[WordRow.__tablename__]
    index = next(i for i in table.indexes if i.name == WORD_TEXT_UNIQUE_INDEX)
    assert index.unique
    assert [str(expression) for expression in index.expressions] == [
        "words.user_id",
        "words.language",
        "lower(text)",
    ]


def test_every_table_is_registered_for_migrations() -> None:
    assert set(Base.metadata.tables) == {"users", "api_tokens", "web_sessions", "words", "reviews"}
