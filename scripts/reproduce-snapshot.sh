#!/usr/bin/env bash
# Reproduce a published snapshot from scratch and prove the new bytes are
# byte-identical to the published bundle.
#
# Strategy:
#   1. Read the existing proof bundle's generatedAt timestamp.
#   2. Stash a copy of the proof bundle so we can verify against it AFTER
#      the re-run overwrites the live one.
#   3. Re-run `ppi aggregate` pinned to the stashed timestamp.
#   4. Run `ppi verify` against the STASHED bundle — passes iff the new
#      outputs hash to the originally-recorded sha256s.
#
# Usage:
#   scripts/reproduce-snapshot.sh [version]
#
# Examples:
#   scripts/reproduce-snapshot.sh longevity@2024-06
#
# Exits 0 iff reproduction is byte-identical. Non-zero exit means the inputs,
# the seed extraction script, OR the toolchain changed — investigate which.

set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || dirname "$(dirname "$(realpath "$0")")")"

version="${1:-longevity@2024-06}"
domain="${version%@*}"
tail="${version#*@}"
proof="src/data/proof.${domain}.v${tail}.json"

[[ -f "$proof" ]] || { echo "no proof bundle at $proof" >&2; exit 1; }

generated_at="$(jq -r '.generatedAt' "$proof")"
[[ "$generated_at" != "null" && -n "$generated_at" ]] || {
  echo "proof bundle missing generatedAt" >&2
  exit 1
}

stash="$(mktemp -t ppi-proof-stash.XXXXXX.json)"
cp "$proof" "$stash"
trap 'rm -f "$stash"' EXIT

echo "→ stashed proof bundle: $stash"

# Inspect inputs to reconstruct the original invocation flags.
extra_flags=()
if jq -e '.inputs[] | select(.source == "huri")' "$stash" >/dev/null; then
  extra_flags+=(--with-huri)
  # Re-pin cache paths from the proof bundle so we point at the same blobs.
  huri_path=$(jq -r '.inputs[] | select(.source == "huri") | .localPath' "$stash")
  hgnc_path=$(jq -r '.inputs[] | select(.source == "hgnc") | .localPath' "$stash")
  [[ -n "$huri_path" ]] && extra_flags+=(--huri-cache "$huri_path")
  [[ -n "$hgnc_path" ]] && extra_flags+=(--hgnc-cache "$hgnc_path")
fi

echo "→ re-running aggregate with generatedAt=$generated_at ${extra_flags[*]}"
cargo run --quiet --bin ppi -- aggregate \
  --domain "$domain" \
  --generated-at "$generated_at" \
  "${extra_flags[@]}"

echo "→ verifying re-emitted outputs against stashed bundle"
cargo run --quiet --bin ppi -- verify --proof "$stash"

echo "✓ reproduction is byte-identical to the published proof bundle"
