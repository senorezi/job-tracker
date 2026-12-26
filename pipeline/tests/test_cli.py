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


def test_adding_listing_and_activating_a_company(database_url, monkeypatch, tmp_path, capsys, connect):
    monkeypatch.setenv("JOBS_DATABASE_URL", database_url)
    payload = tmp_path / "payload.json"
    payload.write_text('{"action": "facetwp_refresh", "data": {"paged": 1}}', encoding="utf-8")
    url = "https://careers.airbnb.com/positions/"
    assert main(["company", "add", "--name", "Airbnb", "--careers-url", url, "--kind", "facetwp",
                 "--url", url, "--payload", str(payload)]) == 0
    assert "as a draft" in capsys.readouterr().out
    assert main(["company", "list"]) == 0
    listed = capsys.readouterr().out
    assert "Airbnb" in listed and "draft" in listed and "0 open" in listed
    assert main(["company", "activate", "1"]) == 1
    assert "run a test first" in capsys.readouterr().err


def test_an_unsafe_company_url_is_refused_before_it_is_stored(database_url, monkeypatch, capsys, connect):
    monkeypatch.setenv("JOBS_DATABASE_URL", database_url)
    assert main(["company", "add", "--name", "X", "--careers-url", "https://x.example.com/", "--kind",
                 "greenhouse", "--url", "https://10.0.0.1/v1/boards/x/jobs"]) == 1
    assert "IP address" in capsys.readouterr().err
    assert connect().execute("SELECT count(*) FROM jobs.companies").fetchone()[0] == 0


def test_check_fails_and_says_why_until_todays_run_is_done(database_url, monkeypatch, capsys, connect):
    monkeypatch.setenv("JOBS_DATABASE_URL", database_url)
    db = connect()
    assert main(["check", "jobs"]) == 0
    assert "nothing to look at" in capsys.readouterr().out
    db.execute("INSERT INTO jobs.companies (name, careers_url, source_kind, url, status, activated_at)"
               " VALUES ('Airbnb', 'https://x', 'facetwp', 'https://x', 'active', now() - interval '3 days')")
    assert main(["check", "jobs"]) == 1
    assert "Airbnb has no run" in capsys.readouterr().err
    assert main(["schedule", "jobs"]) == 0
    assert main(["check", "jobs"]) == 1
    assert "is ready at extract" in capsys.readouterr().err
    db.execute("UPDATE etl.runs SET stage = 'done', state = 'done', finished_at = now()")
    assert main(["check", "jobs"]) == 0
