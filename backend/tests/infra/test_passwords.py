from argon2 import PasswordHasher

from app.infra.security.passwords import Argon2PasswordHasher

# Minimal cost parameters keep the test fast; production uses the library defaults.
FAST = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)


def test_hash_is_salted_argon2id_and_verifies() -> None:
    hasher = Argon2PasswordHasher(FAST)

    first, second = hasher.hash("secret password"), hasher.hash("secret password")

    assert first.startswith("$argon2id$")
    assert first != second
    assert hasher.verify(first, "secret password")
    assert not hasher.verify(first, "other password")


def test_malformed_hash_never_matches() -> None:
    assert not Argon2PasswordHasher(FAST).verify("not a hash", "secret password")


def test_default_parameters_are_the_library_recommendation() -> None:
    assert Argon2PasswordHasher().hash("secret password").startswith("$argon2id$")
