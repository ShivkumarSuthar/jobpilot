"""Remember answers worked out from a job post's text.

Reading a post for skills, scam signs or agency wording takes a few milliseconds, and list pages did it again for
every job on every request (300 jobs: over a second). The answer depends only on the text, so it is kept here,
keyed by a hash of that text: a changed post gets a new hash and is read again. Only the hash is stored, never the
text, and the oldest answers are dropped past `size`.
"""
from __future__ import annotations

import hashlib
import threading
from collections import OrderedDict
from typing import Any, Callable


class TextMemo:
    def __init__(self, size: int = 20000):
        self.size = size
        self._data: OrderedDict[bytes, Any] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, parts: tuple, work: Callable[[], Any]) -> Any:
        h = hashlib.blake2b(digest_size=16)
        for p in parts:
            h.update(str(p or "").encode("utf-8", "replace"))
            h.update(b"\x00")  # ("ab", "c") and ("a", "bc") are different inputs
        key = h.digest()
        with self._lock:
            if key in self._data:
                self._data.move_to_end(key)
                return self._data[key]
        value = work()
        with self._lock:
            self._data[key] = value
            while len(self._data) > self.size:
                self._data.popitem(last=False)
        return value

    def clear(self) -> None:
        with self._lock:
            self._data.clear()


ALL: list[TextMemo] = []


def new(size: int = 20000) -> TextMemo:
    m = TextMemo(size)
    ALL.append(m)
    return m


def clear_all() -> None:
    """Tests: start each one with nothing remembered."""
    for m in ALL:
        m.clear()
