"""CLI entry point for the simulation.

Logs only to stderr. Output on stdout is reserved for JSON results and live streaming protocol.
"""

from __future__ import annotations

import argparse
import json
import logging
from pathlib import Path
import sys
from typing import Any, Dict, Optional

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import yaml
from sim.runner import run_simulation

# Configure logging strictly to stderr
logging.basicConfig(
    level=logging.INFO,
    stream=sys.stderr,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("sim.main")


def main() -> None:
    parser = argparse.ArgumentParser(description="Intelligent Traffic Signal Control Simulation CLI")
    parser.add_argument("--scenario", type=str, default="normal", help="Scenario name or YAML file path")
    parser.add_argument("--controller", type=str, default="level_vanet",
                        help="Controller name (default level_vanet: longest queue down to the next, over VANET; also level, dynamic, dynamic_vanet, fixed, adaptive, ...)")
    parser.add_argument("--seed", type=int, default=1, help="Random seed")
    parser.add_argument("--gui", action="store_true", help="Launch SUMO with GUI")
    parser.add_argument("--params", type=str, default=None, help="Path to custom parameters YAML file")
    parser.add_argument("--run-id", type=str, default="r1", help="Identifier for this run")
    parser.add_argument("--live", action="store_true", help="Enable live streaming mode")
    parser.add_argument("--no-emergency", action="store_true",
                        help="Disable scheduled and on-demand emergency vehicles for this run")
    parser.add_argument("--max-steps", type=int, default=None, help="Override maximum simulation steps")

    # Module 4b / v2 CLI additions
    parser.add_argument(
        "--nav",
        type=str,
        default="none",
        choices=["none", "astar", "aco", "aco_tuned"],
        help="Navigation mode",
    )
    parser.add_argument("--penetration", type=float, default=0.5,
                        help="Share of ordinary vehicles with a VANET radio, 0.0 to 1.0 (default 0.5)")
    parser.add_argument("--nav-fraction", type=float, default=0.3, help="Fraction of navigating vehicles (0.0 to 1.0)")
    parser.add_argument("--loss", type=float, default=0.0, help="Base channel loss probability (0.0 to 1.0)")
    parser.add_argument("--range", type=float, default=300.0, dest="range_m", help="Wireless communication range in meters")
    parser.add_argument("--relay", type=str, default="off", choices=["on", "off"], help="V2V multi-hop relaying")
    parser.add_argument("--aco-params", type=str, default=None, help="Path to custom ACO parameters YAML file")
    parser.add_argument(
        "--eco-fraction", type=float, default=0.0,
        help="Fraction of equipped vehicles that follow GLOSA eco-driving advice (0 = off)",
    )
    parser.add_argument("--eco-commit", type=float, default=None,
                        help="Eco runs: lock the end of a dynamic or level green this many seconds ahead (0 = off)")
    parser.add_argument("--eco-routing", type=str, default=None, choices=["on", "off"],
                        help="Eco cars choose the route with the lowest expected fuel (default: config)")
    parser.add_argument(
        "--eco-select", type=str, default="data", choices=["data", "random"],
        help="How eco cars are chosen: data = the cars burning most fuel above the SUMO fuel-curve model "
             "(default), random = a seeded random share",
    )
    parser.add_argument(
        "--demand", type=float, default=1.0,
        help="Traffic demand factor: every flow of the scenario multiplied by this (0.25 to 2; 1 = as defined)",
    )
    parser.add_argument(
        "--ev-routing", type=str, default="off", choices=["on", "off"],
        help="Ambulances choose and update their route with A* on the TMC map (off: scenario route)",
    )
    parser.add_argument(
        "--network", type=str, default=None, choices=["single", "grid2x2", "grid2x2_zone", "grid2x2_city"],
        help="Override the scenario's network (default: the scenario YAML's network)",
    )
    parser.add_argument(
        "--driver", action="store_true",
        help="One-driver mode (live only): read drive commands as JSON lines on stdin (sim/driver.py)",
    )
    parser.add_argument(
        "--step-delay", type=float, default=0.0,
        help="Wall-clock seconds to wait per simulated second (live demo pacing; 0 = as fast as possible)",
    )

    args = parser.parse_args()

    param_overrides: Optional[Dict[str, Any]] = None
    if args.params:
        params_path = Path(args.params)
        if params_path.exists():
            with open(params_path, "r", encoding="utf-8") as f:
                param_overrides = yaml.safe_load(f)
        else:
            err_msg = f"Params file not found: {args.params}"
            logger.error(err_msg)
            print(
                json.dumps({
                    "type": "status",
                    "run_id": args.run_id,
                    "status": "error",
                    "message": err_msg,
                }),
                flush=True,
            )
            sys.exit(1)

    if args.network:
        # Run a scenario on another network than its YAML default (e.g. emergency on the 2x2 grid)
        param_overrides = dict(param_overrides or {})
        param_overrides["network"] = args.network

    try:
        logger.info(
            "Starting simulation run %s: scenario=%s, controller=%s, seed=%d, nav=%s, live=%s",
            args.run_id,
            args.scenario,
            args.controller,
            args.seed,
            args.nav,
            args.live,
        )

        result = run_simulation(
            scenario=args.scenario,
            controller=args.controller,
            seed=args.seed,
            params=param_overrides,
            gui=args.gui,
            run_id=args.run_id,
            live=args.live,
            max_steps=args.max_steps,
            nav=args.nav,
            penetration=args.penetration,
            nav_fraction=args.nav_fraction,
            loss=args.loss,
            range_m=args.range_m,
            relay=args.relay,
            aco_params=args.aco_params,
            step_delay=max(0.0, args.step_delay),
            eco_fraction=min(1.0, max(0.0, args.eco_fraction)),
            eco_select=args.eco_select,
            eco_commit=args.eco_commit,
            eco_routing=None if args.eco_routing is None else args.eco_routing == "on",
            ev_routing=(args.ev_routing == "on"),
            driver=args.driver,
            demand=min(2.0, max(0.25, args.demand)),
            emergency_enabled=not args.no_emergency,
        )

        # In non-live mode, output result at the end as JSON on stdout
        if not args.live:
            print(json.dumps(result), flush=True)

        sys.exit(0)

    except NotImplementedError as e:
        logger.error("Feature not implemented: %s", e)
        print(
            json.dumps({
                "type": "status",
                "run_id": args.run_id,
                "status": "error",
                "message": f"NotImplementedError: {e}",
            }),
            flush=True,
        )
        sys.exit(1)

    except Exception as e:
        logger.exception("Simulation execution failed: %s", e)
        print(
            json.dumps({
                "type": "status",
                "run_id": args.run_id,
                "status": "error",
                "message": str(e),
            }),
            flush=True,
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
