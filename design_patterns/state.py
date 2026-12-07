"""State pattern support: a state machine with an explicit table of allowed transitions.

Each object that behaves differently per state (ambulance preemption at a junction, the signal
changeover, the driver seat, the simulation lifecycle in the gateway) names its states and the moves
allowed between them. Making the table explicit means an illegal move (for example an ambulance
green straight from a conflicting green, skipping yellow and all-red) is caught and testable instead of
silently happening. Listeners are told about every change (Observer).

The gateway's lifecycle uses the JavaScript twin, ``design_patterns/js/stateMachine.js``.
"""

from __future__ import annotations

from typing import Callable, Dict, Generic, Hashable, Iterable, List, Optional, TypeVar

S = TypeVar("S", bound=Hashable)


class InvalidTransition(RuntimeError):
    pass


class StateMachine(Generic[S]):
    def __init__(self, name: str, initial: S, transitions: Dict[S, Iterable[S]]) -> None:
        self.name = name
        self._allowed: Dict[S, frozenset] = {s: frozenset(nxt) for s, nxt in transitions.items()}
        if initial not in self._allowed:
            raise ValueError(f"{name}: initial state {initial!r} is not in the transition table")
        for s, nxt in self._allowed.items():
            unknown = [n for n in nxt if n not in self._allowed]
            if unknown:
                raise ValueError(f"{name}: {s!r} leads to unknown state(s) {unknown!r}")
        self.state: S = initial
        self.history: List[S] = [initial]
        self._listeners: List[Callable[[S, S], None]] = []

    def can(self, target: S) -> bool:
        return target == self.state or target in self._allowed[self.state]

    def to(self, target: S) -> bool:
        """Move to ``target``; False if already there. Raises InvalidTransition for a move not in the table."""
        if target == self.state:
            return False
        if target not in self._allowed.get(self.state, ()):
            raise InvalidTransition(f"{self.name}: {self.state!r} -> {target!r} is not allowed")
        previous, self.state = self.state, target
        self.history.append(target)
        for fn in list(self._listeners):
            fn(previous, target)
        return True

    def on_change(self, fn: Callable[[S, S], None]) -> Callable[[], None]:
        """Subscribe to transitions; returns the unsubscribe function."""
        self._listeners.append(fn)
        return lambda: self._listeners.remove(fn) if fn in self._listeners else None

    def allowed(self, state: Optional[S] = None) -> frozenset:
        return self._allowed[self.state if state is None else state]
