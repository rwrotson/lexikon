import httpx2

from app.infra.http import CONNECT_RETRIES, CONNECT_TIMEOUT, KEEPALIVE_EXPIRY, create_client


async def test_client_retries_short_connects_and_keeps_connections_warm() -> None:
    client = create_client("https://provider.test", {"X-Key": "secret"}, 10.0)

    assert str(client.base_url) == "https://provider.test"
    assert client.headers["X-Key"] == "secret"
    assert (client.timeout.connect, client.timeout.read) == (CONNECT_TIMEOUT, 10.0)
    assert not client.follow_redirects
    transport = client._transport
    assert isinstance(transport, httpx2.AsyncHTTPTransport)
    pool = transport._pool
    assert (pool._retries, pool._keepalive_expiry) == (CONNECT_RETRIES, KEEPALIVE_EXPIRY)
    await client.aclose()


async def test_client_follows_redirects_on_request() -> None:
    client = create_client("https://provider.test", {}, 10.0, follow_redirects=True)

    assert client.follow_redirects
    await client.aclose()
