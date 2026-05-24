#!/usr/bin/env bash
# Verify a published snapshot against its proof bundle. No network — pure
# re-hash of every input + output the bundle enumerates.
#
# Usage:
#   scripts/verify-snapshot.sh [version]
#
# Examples:
#   scripts/verify-snapshot.sh longevity@2024-06
#   scripts/verify-snapshot.sh                       # defaults to longevity@2024-06
#
# Exits 0 iff every recorded sha256 matches the on-disk bytes AND the bundle
# itself was published with all invariants green.

set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || dirname "$(dirname "$(realpath "$0")")")"

version="${1:-longevity@2024-06}"

cargo run --quiet --bin ppi -- verify --version "$version"
