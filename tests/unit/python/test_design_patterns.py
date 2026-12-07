"""Unit tests of the design-pattern package (design_patterns/) and of its use in the simulation."""

from __future__ import annotations

import threading

import pytest

from design_patterns import EventBus, EventQueue, InvalidTransition, Registry, StateMachine, lazy_singleton


# ---------------------------------------------------------------- Factory
class TestRegistry:
    def test_creates_by_name_case_insensitively(self):
        reg: Registry[str] = Registry("greeting", {"hello": lambda name: f"hello {name}"})
        assert reg.create("HELLO", "x") == "hello x"
        assert "Hello" in reg and "bye" not in reg and 42 not in reg
        assert reg.names() == ["hello"] and len(reg) == 1

    def test_unknown_name_lists_the_known_ones(self):
        reg: Registry[int] = Registry("thing", {"a": int, "b": float})
        with pytest.raises(ValueError, match=r"Unknown thing 'c' \(known: a, b\)"):
            reg.create("c")

    def test_register_as_decorator_and_refuses_a_different_duplicate(self):
        reg: Registry[int] = Registry("number")

        @reg.register("one")
        def one() -> int:
            return 1

        assert reg.create("one") == 1
        reg.register("one", one)  # same builder again: harmless
        with pytest.raises(ValueError, match="already registered"):
            reg.register("one", lambda: 2)


# ---------------------------------------------------------------- Singleton
class TestLazySingleton:
    def test_builds_once_on_first_use(self):
        calls = []

        @lazy_singleton
        def config():
            calls.append(1)
            return {"k": 1}

        assert not config.built
        assert config() is config()
        assert calls == [1] and config.built
        config.reset()
        config()
        assert calls == [1, 1]

    def test_builds_once_under_concurrent_first_calls(self):
        calls = []
        gate = threading.Barrier(8)

        @lazy_singleton
        def slow():
            calls.append(1)
            return object()

        results = []

        def worker():
            gate.wait()
            results.append(slow())

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert len(calls) == 1
        assert all(r is results[0] for r in results)

    def test_fuel_curves_are_a_process_wide_singleton(self):
        from sim.eco_speed import curves

        assert curves() is curves()
        assert "car" in curves()


# ---------------------------------------------------------------- State
class TestStateMachine:
    TABLE = {"NORMAL": ["TRANSITION"], "TRANSITION": ["EV_GREEN"], "EV_GREEN": ["EXIT"], "EXIT": ["RECOVERY"],
             "RECOVERY": ["NORMAL"]}

    def test_follows_the_preemption_cycle_and_notifies(self):
        sm = StateMachine("preemption", "NORMAL", self.TABLE)
        seen = []
        off = sm.on_change(lambda a, b: seen.append((a, b)))
        for s in ["TRANSITION", "EV_GREEN", "EXIT", "RECOVERY", "NORMAL"]:
            assert sm.to(s)
        off()
        sm.to("TRANSITION")
        assert seen[0] == ("NORMAL", "TRANSITION") and len(seen) == 5
        assert sm.history[-1] == "TRANSITION"

    def test_refuses_an_ambulance_green_without_the_safe_transition(self):
        sm = StateMachine("preemption", "NORMAL", self.TABLE)
        assert not sm.can("EV_GREEN")
        with pytest.raises(InvalidTransition, match="NORMAL' -> 'EV_GREEN"):
            sm.to("EV_GREEN")
        assert sm.state == "NORMAL"
        assert sm.to("NORMAL") is False  # staying is not a move

    def test_validates_the_table(self):
        with pytest.raises(ValueError, match="unknown state"):
            StateMachine("x", "A", {"A": ["B"]})
        with pytest.raises(ValueError, match="initial state"):
            StateMachine("x", "Z", {"A": []})


# ---------------------------------------------------------------- Observer
class TestObserver:
    def test_event_bus_push(self):
        bus = EventBus()
        got = []
        off = bus.subscribe("tick", lambda t: got.append(("a", t)))
        bus.subscribe("*", lambda topic, t: got.append(("*", topic, t)))
        assert bus.publish("tick", 1) == 2
        off()
        bus.publish("tick", 2)
        assert got == [("a", 1), ("*", "tick", 1), ("*", "tick", 2)]

    def test_event_bus_runs_every_observer_before_raising(self):
        bus = EventBus()
        got = []

        def bad(_):
            raise RuntimeError("observer failed")

        bus.subscribe("t", bad)
        bus.subscribe("t", got.append)
        with pytest.raises(RuntimeError):
            bus.publish("t", 7)
        assert got == [7]

    def test_event_queue_pull_keeps_order(self):
        q = EventQueue()
        q.emit({"k": 1})
        q.emit({"k": 2})
        assert [e["k"] for e in q.pop_events()] == [1, 2]
        assert q.pop_events() == []


# ---------------------------------------------------------------- Strategy / Adapter / Factory in the simulation
class TestPatternsInTheSimulation:
    def test_every_signal_strategy_derives_from_the_interface(self):
        from design_patterns.strategy import interfaces, signal_strategies

        base, _planner = interfaces()
        strategies = signal_strategies()
        assert {"fixed", "adaptive", "level_vanet", "dynamic", "adaptive_ev_vanet"} <= set(strategies)
        assert all(issubclass(cls, base) for cls in strategies.values())

    def test_controller_factory_uses_the_registry_and_rejects_unknown_names(self):
        from sim.controllers.factory import CONTROLLERS, create_controller

        assert isinstance(CONTROLLERS, Registry)
        with pytest.raises(ValueError, match="not supported"):
            create_controller("does_not_exist", "J0", {}, provider=None)

    def test_route_planner_factory(self):
        from design_patterns.strategy import routing_strategies
        from sim.navigation.planners import PLANNERS, make_planner

        assert set(routing_strategies()) == {"astar", "distance", "aco", "aco_tuned"}
        assert isinstance(PLANNERS, Registry)
        assert make_planner("none", graph=None) is None
        with pytest.raises(ValueError, match="Unknown navigation mode"):
            make_planner("teleport", graph=None)

    def test_both_state_providers_adapt_the_same_interface(self):
        from design_patterns.adapter import adapters, target_interface

        target = target_interface()
        oracle, vanet = adapters()
        assert issubclass(oracle, target) and issubclass(vanet, target)
        for name in ("get_queues", "get_ev_info", "get_edge_speeds"):
            assert callable(getattr(oracle, name)) and callable(getattr(vanet, name))
