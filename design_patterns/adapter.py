"""Adapter pattern: one target interface over very different data sources.

Target interface: ``StateProvider`` (``sim/sensing.py``): ``get_queues``, ``get_ev_info``,
``get_edge_speeds``. Adapters:

* ``OracleStateProvider`` (``sim/sensing.py``) adapts SUMO/TraCI: the exact queues and positions.
* ``VanetStateProvider`` (``sim/vanet/sensing_vanet.py``) adapts what roadside units estimated from
  radio beacons (range, loss, delay, partial penetration).

The same controller code therefore runs on exact data or on VANET data: the core comparison of the
research. On the gateway side, ``SimProcess`` (``server/src/simProcess.js``) adapts the Python child
process (JSON lines on stdout, commands on stdin) to Node events and a ``send(cmd)`` method.
"""

from __future__ import annotations


def target_interface():
    from sim.sensing import StateProvider

    return StateProvider


def adapters():
    """(OracleStateProvider, VanetStateProvider): the two adapters of the StateProvider interface."""
    from sim.sensing import OracleStateProvider
    from sim.vanet.sensing_vanet import VanetStateProvider

    return OracleStateProvider, VanetStateProvider
