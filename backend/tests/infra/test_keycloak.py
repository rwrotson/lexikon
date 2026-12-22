import base64
import json
import time
from collections.abc import Callable

import jwt
import pytest
from cryptography.hazmat.primitives import serialization

from app.infra.security.keycloak import KEYS_MAX_AGE, KEYS_RETRY_INTERVAL, create_identity_verifier
from app.services.identity import Identity, IdentityUnavailableError, InvalidAccessTokenError
from tests.realm import ISSUER, SETTINGS, FakeRealm, signing_key


@pytest.fixture
def realm() -> FakeRealm:
    return FakeRealm()


@pytest.fixture
def advance(monkeypatch: pytest.MonkeyPatch) -> Callable[[float], None]:
    now = 1000.0

    def move(seconds: float) -> None:
        nonlocal now
        now += seconds
        monkeypatch.setattr("app.infra.security.keycloak.monotonic", lambda: now)

    move(0)
    return move


async def test_token_identifies_the_person(realm: FakeRealm) -> None:
    identity = await realm.verifier().verify(realm.token())

    assert identity == Identity(
        "subject-1", "ada@example.test", email_verified=True, roles=frozenset({"access"})
    )
    assert realm.requests == ["http://keycloak:8080/realms/uye/protocol/openid-connect/certs"]


async def test_missing_or_malformed_claims_grant_nothing(realm: FakeRealm) -> None:
    verifier = realm.verifier()

    bare = await verifier.verify(realm.token(email=None, email_verified=None, roles=None))
    odd = await verifier.verify(realm.token(email=["x"], email_verified="true", roles="access"))

    assert bare == odd == Identity("subject-1", None, email_verified=False, roles=frozenset())


@pytest.mark.parametrize(
    "changes",
    [
        {"iss": "https://auth.example.test/realms/uye-internal"},
        {"iss": f"{ISSUER}/"},
        {"aud": "lexikon"},
        {"aud": ["account"]},
        {"azp": "uyepress"},
        {"exp": int(time.time()) - 31},
        {"nbf": int(time.time()) + 600},
        {"iss": None},
        {"aud": None},
        {"azp": None},
        {"exp": None},
        {"iat": None},
        {"sub": None},
        {"key": "foreign"},
    ],
    ids=str,
)
async def test_other_tokens_are_refused(realm: FakeRealm, changes: dict[str, object]) -> None:
    with pytest.raises(InvalidAccessTokenError):
        await realm.verifier().verify(realm.token(**changes))  # type: ignore[arg-type]


def forge(header: dict[str, object], token: str, key: bytes | None) -> str:
    """Re-sign the claims of a token under another algorithm, bypassing PyJWT's own checks."""

    def encode(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

    message = f"{encode(json.dumps(header).encode())}.{token.split('.')[1]}"
    signature = jwt.algorithms.HMACAlgorithm(jwt.algorithms.HMACAlgorithm.SHA256)
    return f"{message}.{encode(signature.sign(message.encode(), key)) if key else ''}"


async def test_other_algorithms_are_refused(realm: FakeRealm) -> None:
    verifier = realm.verifier()
    public_key = signing_key("key-1").public_key()
    pem = public_key.public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )

    for token in (
        realm.token(algorithm="RS512"),
        realm.token(algorithm="PS256"),
        forge({"alg": "none", "kid": "key-1"}, realm.token(), None),
        # The classic confusion: the public key used as an HMAC secret.
        forge({"alg": "HS256", "kid": "key-1"}, realm.token(), pem),
    ):
        with pytest.raises(InvalidAccessTokenError):
            await verifier.verify(token)
    assert realm.requests == []


@pytest.mark.parametrize("token", ["", "x", "a.b.c", "lxs_session"])
async def test_garbage_is_refused_without_asking_keycloak(realm: FakeRealm, token: str) -> None:
    with pytest.raises(InvalidAccessTokenError):
        await realm.verifier().verify(token)
    assert realm.requests == []


async def test_token_without_a_key_id_is_refused(realm: FakeRealm) -> None:
    claims = jwt.decode(realm.token(), options={"verify_signature": False})
    token = jwt.encode(claims, signing_key("key-1"), algorithm="RS256")

    with pytest.raises(InvalidAccessTokenError):
        await realm.verifier().verify(token)


async def test_rotated_keys_are_fetched_once(
    realm: FakeRealm, advance: Callable[[float], None]
) -> None:
    verifier = realm.verifier()
    old = realm.token()
    await verifier.verify(old)
    await verifier.verify(old)
    assert len(realm.requests) == 1

    realm.key_ids.append("key-2")
    new = realm.token()
    advance(KEYS_RETRY_INTERVAL + 1)
    for token in (new, old, new):
        await verifier.verify(token)
    assert len(realm.requests) == 2

    # A key that Keycloak no longer publishes stops working with the next refresh.
    realm.key_ids.remove("key-1")
    advance(KEYS_MAX_AGE + 1)
    await verifier.verify(new)
    with pytest.raises(InvalidAccessTokenError):
        await verifier.verify(old)


async def test_invented_key_ids_do_not_flood_keycloak(realm: FakeRealm) -> None:
    verifier = realm.verifier()
    await verifier.verify(realm.token())
    forged = FakeRealm(["invented"]).token()

    for _ in range(3):
        with pytest.raises(InvalidAccessTokenError):
            await verifier.verify(forged)

    assert len(realm.requests) == 1


async def test_known_keys_survive_an_outage(
    realm: FakeRealm, advance: Callable[[float], None]
) -> None:
    verifier = realm.verifier()
    await verifier.verify(realm.token())
    realm.down = True
    advance(KEYS_MAX_AGE + 1)

    await verifier.verify(realm.token())
    await verifier.verify(realm.token())
    assert len(realm.requests) == 2

    realm.key_ids.append("key-2")
    with pytest.raises(IdentityUnavailableError):
        await verifier.verify(realm.token())


@pytest.mark.parametrize(
    "failure", [{"down": True}, {"status": 500}, {"body": {"keys": []}}, {"body": ["no keys"]}]
)
async def test_unavailable_keys_are_a_temporary_failure(
    realm: FakeRealm, advance: Callable[[float], None], failure: dict[str, object]
) -> None:
    for name, value in failure.items():
        setattr(realm, name, value)
    verifier = realm.verifier()

    for _ in range(2):
        with pytest.raises(IdentityUnavailableError):
            await verifier.verify(realm.token())
    assert len(realm.requests) == 1

    realm.down, realm.status, realm.body = False, 200, None
    advance(KEYS_RETRY_INTERVAL + 1)
    await verifier.verify(realm.token())


async def test_verifier_exists_only_with_a_realm() -> None:
    assert create_identity_verifier(None) is None
    verifier = create_identity_verifier(SETTINGS)
    assert verifier is not None
    await verifier.close()
