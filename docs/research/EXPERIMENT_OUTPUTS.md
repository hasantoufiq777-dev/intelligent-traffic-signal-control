# Simulation & Evaluation Results

The [results directory](../../results/) contains evaluation benchmarks, scenario logs, and performance metrics for the Intelligent Traffic Signal Control system:

- `results/csv/runs/` contains per-run traffic metrics and emergency preemption events.
- `results/csv/experiments/` contains the main evaluation checkpoint and the VANET, navigation, and incident experiment tables.
- The `dynamic/`, `eco_features/`, `eco_select/`, `ga/`, and `level/` subdirectories of `results/csv/` contain the published raw comparison data and GA history.
- Summary JSON, Markdown, and plots stay in their experiment folders under `results/`.
- `tripinfo/`: Per-vehicle SUMO trip records (emissions, waiting time, travel time, route choices).
- `*.log`: Runner and simulation execution logs.
