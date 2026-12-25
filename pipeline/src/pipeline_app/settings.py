"""Where each database is. <NAME>_DATABASE_URL from the environment (on the server, the
systemd unit's EnvironmentFile), or from pipeline/.env on the PC."""

import os
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parents[2]
MIGRATIONS = PIPELINE_DIR / "migrations"
ENV_FILE = PIPELINE_DIR / ".env"

# Each database and the schemas it holds, in migration order (see etl.infrastructure.migrate).
DATABASES: dict[str, list[str]] = {
    "jobs": ["etl", "jobs", "accounts"],
}


class SettingsError(Exception):
    pass


def _env_file() -> dict[str, str]:
    if not ENV_FILE.exists():
        return {}
    values = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def database_url(name: str) -> str:
    if name not in DATABASES:
        raise SettingsError(f"no database named {name!r} (known: {', '.join(DATABASES)})")
    key = f"{name.upper()}_DATABASE_URL"
    url = os.environ.get(key) or _env_file().get(key)
    if not url:
        raise SettingsError(f"{key} isn't set: put it in the environment or in {ENV_FILE}")
    return url
