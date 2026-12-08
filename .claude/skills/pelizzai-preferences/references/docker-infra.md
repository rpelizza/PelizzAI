# Docker and infrastructure

Read when the task touches Docker, images, containers, or infrastructure.

- Use lean images, explicit versions, and reproducible builds; prefer multi-stage builds when they make sense.
- Do not include secrets in images, commits, logs, or build artifacts; use environment variables and secure configuration mechanisms.
- Configure volumes, networks, permissions, and non-root users per the service's needs.
- Do not introduce Docker, queues, caching, observability, or extra infrastructure without benefit proportional to the task.
