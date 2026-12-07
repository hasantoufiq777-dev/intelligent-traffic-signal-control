"""Singleton pattern, in its Pythonic form: one lazily built instance per process.

``@lazy_singleton`` turns a zero-argument builder into an accessor that builds the value on first
use, under a lock, and returns the same object afterwards. Used for read-only data that is expensive to
load and identical for the whole process: the fuel/CO2 curves in ``sim/eco_speed.py``.

A global *class* singleton was deliberately not used for stateful objects (the gateway's live channel,
the configuration): those are created once in the composition root and passed down, so tests can run
several gateways side by side. ``reset()`` exists for tests only.
"""

from __future__ import annotations

import functools
import threading
from typing import Callable, Generic, TypeVar

T = TypeVar("T")
_UNSET = object()


class _LazySingleton(Generic[T]):
    def __init__(self, build: Callable[[], T]) -> None:
        self._build = build
        self._value: object = _UNSET
        self._lock = threading.Lock()
        functools.update_wrapper(self, build)

    def __call__(self) -> T:
        value = self._value
        if value is _UNSET:
            with self._lock:  # double-checked: build exactly once even with several threads
                if self._value is _UNSET:
                    self._value = self._build()
                value = self._value
        return value  # type: ignore[return-value]

    @property
    def built(self) -> bool:
        return self._value is not _UNSET

    def reset(self) -> None:
        """Forget the instance (tests only); the next call builds a new one."""
        with self._lock:
            self._value = _UNSET


def lazy_singleton(build: Callable[[], T]) -> _LazySingleton[T]:
    """Decorator: the decorated builder runs once, on first call; every call returns that instance."""
    return _LazySingleton(build)
