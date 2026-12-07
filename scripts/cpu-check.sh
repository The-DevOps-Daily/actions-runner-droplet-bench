#!/usr/bin/env bash
# Per-core CPU check: OpenSSL SHA-256 throughput on 16 KiB blocks, one process, then one per vCPU.
# Run on an idle host. Prints the CPU model and the two throughput numbers (kB/s).
set -euo pipefail
model=$(lscpu | sed -n 's/^Model name: *//p')
one=$(openssl speed -seconds 5 -bytes 16384 -evp sha256 2>/dev/null | awk '/^sha256|^SHA256/{print $NF}' | tail -1)
all=$(openssl speed -seconds 5 -bytes 16384 -multi "$(nproc)" -evp sha256 2>/dev/null | awk '/^sha256|^SHA256|evp/{v=$NF} END{print v}')
echo "cpu=\"$model\" nproc=$(nproc) sha256_16k_one=${one} sha256_16k_all=${all}"
