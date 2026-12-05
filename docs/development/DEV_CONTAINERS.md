# GitHub Codespaces & Dev Containers

Configuration for running the complete ITSC development environment in GitHub Codespaces or VS Code Remote Containers. The files are in [`.devcontainer/`](../../.devcontainer/).

- `devcontainer.json`: Container specifications, port forwards (3000, 5000, 8000), and VS Code extensions.
- `setup.sh`: Post-create setup script installing SUMO, Python dependencies, and Node packages.
- `start.sh`: Services launcher for live simulation and dashboard server.
