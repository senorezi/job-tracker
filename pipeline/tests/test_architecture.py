"""Imports must point inward: domain <- application <- infrastructure <- pipeline_app.

And the engine (etl) must never import a pipeline built on it (jobtracker), so the
next ETL project can reuse it unchanged.
"""

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[1] / "src"
# Libraries that do I/O. (urllib.parse is pure string handling, so only urllib.request is listed.)
DRIVERS = ["psycopg", "httpx", "sqlite3", "requests", "urllib.request", "socket"]

# (package, layer) -> module prefixes it may not import.
FORBIDDEN = {
    ("etl", "domain"): ["etl.application", "etl.infrastructure", "jobtracker", "pipeline_app", *DRIVERS],
    ("etl", "application"): ["etl.infrastructure", "jobtracker", "pipeline_app", *DRIVERS],
    ("etl", "infrastructure"): ["jobtracker", "pipeline_app"],
    ("jobtracker", "domain"): ["jobtracker.application", "jobtracker.infrastructure", "etl.application",
                               "etl.infrastructure", "pipeline_app", *DRIVERS],
    ("jobtracker", "application"): ["jobtracker.infrastructure", "etl.infrastructure", "pipeline_app",
                                    *DRIVERS],
    ("jobtracker", "infrastructure"): ["pipeline_app"],
}


def imports(path: Path) -> set[str]:
    found = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            found |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.add(node.module)
    return found


def violations(package: str, layer: str) -> list[str]:
    folder = SRC / package / layer
    return [
        f"{path.relative_to(SRC)} imports {module}"
        for path in folder.rglob("*.py")
        for module in imports(path)
        if any(module == f or module.startswith(f + ".") for f in FORBIDDEN[(package, layer)])
    ]


@pytest.mark.parametrize("package, layer", FORBIDDEN)
def test_imports_point_inward(package, layer):
    assert not violations(package, layer)


def test_the_engine_never_imports_a_pipeline_built_on_it():
    bad = [
        f"{path.relative_to(SRC)} imports {module}"
        for path in (SRC / "etl").rglob("*.py")
        for module in imports(path)
        if module == "jobtracker" or module.startswith("jobtracker.")
    ]
    assert not bad
