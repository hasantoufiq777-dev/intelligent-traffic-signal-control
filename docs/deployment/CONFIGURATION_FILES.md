# Deployment Configurations

Deployment files and services for hosting the Intelligent Traffic Signal Control platform:

- `docker-compose.yml` / `docker-compose.prod.yml`: Single and multi-container Docker deployment specs.
Files in [`deploy/`](../../deploy/)

- `itsc-gateway.service`: systemd service configuration for the Node.js API gateway.
- `nginx.conf` / `Caddyfile`: Reverse proxy and TLS configurations for web dashboard and WebSocket streaming.
- `backup.sh`: Database and log rotation backup script.
