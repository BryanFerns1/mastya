#!/usr/bin/env bash
# Quick start: install packages, start the backend, start the simulator.
# Usage: bash start.sh [scenario]   (default scenario: blockage)
set -e

cd "$(dirname "$0")"

export MATSYA_HOST="${MATSYA_HOST:-0.0.0.0}"
export MATSYA_PORT="${MATSYA_PORT:-5000}"
SCENARIO="${1:-blockage}"

PY=python
command -v "$PY" >/dev/null 2>&1 || PY=python3
"$PY" -m pip install -q -r requirements.txt

cleanup() {
  [ -n "$SIM_PID" ] && kill "$SIM_PID" 2>/dev/null || true
  [ -n "$API_PID" ] && kill "$API_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

"$PY" -m backend.app &
API_PID=$!

for _ in $(seq 1 40); do
  if "$PY" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:${MATSYA_PORT}/api/health')" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

echo "Backend ready. Open port ${MATSYA_PORT} in the browser."
echo "Simulator scenario: ${SCENARIO}"
"$PY" -m simulation.sensor_simulator --scenario "$SCENARIO" --interval 10 &
SIM_PID=$!

wait "$API_PID"
