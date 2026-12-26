"""Run every offline check, reporting failures after all jobs finish."""

import argparse
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
CHECKS = {
    "unit": [sys.executable, "-m", "pytest", "-q", "tests/unit", "-o", "log_cli=false"],
    **{app: ["npm", "run", "build", "--prefix", f"frontend/{app}"]
       for app in ("student", "staff", "admin")},
}


def run(name: str) -> bool:
    start = perf_counter()
    try:
        result = subprocess.run(CHECKS[name], cwd=ROOT, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True)
    except OSError as exc:
        print(f"{name} failed to start: {exc}", file=sys.stderr)
        return False
    print(f"[{name}] {perf_counter() - start:.2f}s\n{result.stdout}", flush=True)
    return result.returncode == 0


def check(serial: bool) -> bool:
    with ThreadPoolExecutor(max_workers=1 if serial else len(CHECKS)) as pool:
        # Collect every result even when the first command fails.
        results = list(pool.map(run, CHECKS))
    return all(results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", action="store_true", help="run one job at a time")
    sys.exit(0 if check(parser.parse_args().serial) else 1)
