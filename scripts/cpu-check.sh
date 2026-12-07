#!/usr/bin/env bash
# Plain single-thread CPU check: a fixed pure-Python integer loop, best of 3 (seconds, lower is faster).
# Deliberately not a crypto benchmark: SHA/AES extensions make those 5-10x apart for reasons that do
# not apply to a Node build. Also records whether the CPU exposes SHA extensions.
set -euo pipefail
model=$(lscpu | sed -n 's/^Model name: *//p')
best=$(python3 - <<'PY'
import time
def work():
    s = 0
    for i in range(20_000_000):
        s += i * i % 7
    return s
times = []
for _ in range(3):
    t = time.perf_counter(); work(); times.append(time.perf_counter() - t)
print(f"{min(times):.2f}")
PY
)
sha=$(grep -qw sha_ni /proc/cpuinfo && echo yes || echo no)
echo "cpu=\"$model\" nproc=$(nproc) python_loop_best_of_3_s=$best sha_ni=$sha"
