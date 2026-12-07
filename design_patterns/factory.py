"""Factory pattern: a registry that maps a name to the callable that builds the product.

Used by ``sim/controllers/factory.py`` (signal controller per junction) and
``sim/navigation/planners.py`` (route planner per navigation mode). Callers ask for a product by the
name given on the command line or by the dashboard and never branch on it; adding a product is one
``register`` call. Unknown names fail with a message that lists the known ones.
"""

from __future__ import annotations

from typing import Callable, Dict, Generic, Iterator, Optional, TypeVar

T = TypeVar("T")


class Registry(Generic[T]):
    """Case-insensitive name -> builder table (Factory Method behind a lookup)."""

    def __init__(self, kind: str, items: Optional[Dict[str, Callable[..., T]]] = None) -> None:
        self.kind = kind
        self._items: Dict[str, Callable[..., T]] = {}
        for name, builder in (items or {}).items():
            self.register(name, builder)

    def register(self, name: str, builder: Optional[Callable[..., T]] = None):
        """Add ``builder`` under ``name``; usable as a decorator: ``@registry.register("x")``."""
        key = name.lower()

        def add(b: Callable[..., T]) -> Callable[..., T]:
            if key in self._items and self._items[key] is not b:
                raise ValueError(f"{self.kind} {name!r} is already registered")
            self._items[key] = b
            return b

        return add(builder) if builder is not None else add

    def get(self, name: str) -> Callable[..., T]:
        key = (name or "").lower()
        if key not in self._items:
            raise ValueError(f"Unknown {self.kind} {name!r} (known: {', '.join(self._items)})")
        return self._items[key]

    def create(self, name: str, *args, **kwargs) -> T:
        """Build the product registered under ``name``."""
        return self.get(name)(*args, **kwargs)

    def __contains__(self, name: object) -> bool:
        return isinstance(name, str) and name.lower() in self._items

    def __iter__(self) -> Iterator[str]:
        return iter(self._items)

    def __len__(self) -> int:
        return len(self._items)

    def __getitem__(self, name: str) -> Callable[..., T]:
        return self.get(name)

    def items(self):
        return self._items.items()

    def names(self) -> list:
        return list(self._items)
