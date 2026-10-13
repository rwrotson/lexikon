from uuid import uuid4

from pydantic import SecretStr

from app.infra.security.tokens import HmacTokenSigner, create_token_signer


def test_signature_verifies_only_for_its_identifier_and_key() -> None:
    signer = HmacTokenSigner(b"k" * 32)
    token_id = uuid4()

    signature = signer.sign(token_id)

    assert signature == signer.sign(token_id)
    assert "=" not in signature
    assert signer.verify(token_id, signature)
    assert not signer.verify(uuid4(), signature)
    assert not HmacTokenSigner(b"x" * 32).verify(token_id, signature)
    assert not signer.verify(token_id, "")
    assert not signer.verify(token_id, "подпись")


def test_signer_exists_only_with_a_configured_key() -> None:
    assert create_token_signer(None) is None
    signer = create_token_signer(SecretStr("k" * 32))
    assert signer is not None
    token_id = uuid4()
    assert signer.verify(token_id, HmacTokenSigner(b"k" * 32).sign(token_id))
