import httpx2

# A stalled TCP or TLS handshake is abandoned early and retried instead of using up the budget.
CONNECT_TIMEOUT = 3.0
CONNECT_RETRIES = 2
KEEPALIVE_EXPIRY = 60.0


def create_client(
    base_url: str,
    headers: dict[str, str],
    timeout: float,
    *,
    follow_redirects: bool = False,
    proxy_url: str | None = None,
) -> httpx2.AsyncClient:
    """HTTP client for external providers: short retried connects and warm connections."""
    # httpcore retries only failed connections, so a request is never sent twice.
    transport = httpx2.AsyncHTTPTransport(
        retries=CONNECT_RETRIES,
        limits=httpx2.Limits(keepalive_expiry=KEEPALIVE_EXPIRY),
        proxy=proxy_url,
    )
    return httpx2.AsyncClient(
        base_url=base_url,
        headers=headers,
        timeout=httpx2.Timeout(timeout, connect=CONNECT_TIMEOUT),
        follow_redirects=follow_redirects,
        transport=transport,
        trust_env=False,
    )
