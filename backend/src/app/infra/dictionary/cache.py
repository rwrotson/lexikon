import time
from collections import OrderedDict
from collections.abc import Hashable


class TTLCache[V]:
    """Small in-memory cache whose entries expire after a time to live; zero disables it."""

    def __init__(self, ttl: float, max_size: int = 256) -> None:
        self._ttl = ttl
        self._max_size = max_size
        self._items: OrderedDict[Hashable, tuple[float, V]] = OrderedDict()

    def get(self, key: Hashable) -> tuple[V] | None:
        """Return the cached value in a one-tuple, so a cached None stays distinguishable."""
        item = self._items.get(key)
        if item is None:
            return None
        expires_at, value = item
        if expires_at < time.monotonic():
            del self._items[key]
            return None
        self._items.move_to_end(key)
        return (value,)

    def put(self, key: Hashable, value: V) -> None:
        """Store a value, evicting the least recently used entry when full."""
        if self._ttl <= 0:
            return
        self._items[key] = (time.monotonic() + self._ttl, value)
        self._items.move_to_end(key)
        while len(self._items) > self._max_size:
            self._items.popitem(last=False)
