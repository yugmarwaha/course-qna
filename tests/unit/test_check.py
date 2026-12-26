import importlib.util
from pathlib import Path

import pytest


@pytest.mark.parametrize("serial", [True, False])
def test_check_runs_every_job_and_reports_failure(monkeypatch, serial):
    path = Path(__file__).resolve().parents[2] / "scripts/check.py"
    spec = importlib.util.spec_from_file_location("check", path)
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    calls = []

    def fake(name):
        calls.append(name)
        return name != "unit"

    monkeypatch.setattr(runner, "run", fake)
    assert not runner.check(serial)
    assert sorted(calls) == ["admin", "staff", "student", "unit"]
