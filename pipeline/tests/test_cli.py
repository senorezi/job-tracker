import pytest

from pipeline_app import settings
from pipeline_app.cli import main


def test_migrate_applies_then_reports_up_to_date(database_url, monkeypatch, capsys):
    monkeypatch.setenv("JOBS_DATABASE_URL", database_url)
    assert main(["migrate", "--database", "jobs"]) == 0
    main(["migrate", "--database", "jobs"])
    assert capsys.readouterr().out.strip().splitlines()[-1] == "up to date"


def test_a_missing_database_setting_says_which(monkeypatch, tmp_path, capsys):
    monkeypatch.delenv("JOBS_DATABASE_URL", raising=False)
    monkeypatch.setattr(settings, "ENV_FILE", tmp_path / ".env")
    assert main(["migrate", "--database", "jobs"]) == 1
    assert "JOBS_DATABASE_URL isn't set" in capsys.readouterr().err


def test_the_env_file_is_read_when_the_environment_has_nothing(monkeypatch, tmp_path):
    env = tmp_path / ".env"
    env.write_text("# comment\nJOBS_DATABASE_URL = postgresql://x@localhost/jobs\n", encoding="utf-8")
    monkeypatch.delenv("JOBS_DATABASE_URL", raising=False)
    monkeypatch.setattr(settings, "ENV_FILE", env)
    assert settings.database_url("jobs") == "postgresql://x@localhost/jobs"


def test_an_unknown_pipeline_is_refused(capsys):
    assert main(["worker", "nothing", "extract"]) == 2
    assert "no pipeline named 'nothing'" in capsys.readouterr().err


def test_an_unknown_database_is_refused_by_the_parser():
    with pytest.raises(SystemExit):
        main(["migrate", "--database", "nope"])
