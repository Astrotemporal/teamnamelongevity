#!/usr/bin/env bash
# Sequentially train GNRE → GFlowNet → Ensemble against the current snapshot.
# Designed to be `nohup`-able for an unattended overnight run. Auto-detects
# hardware (MPS on Apple Silicon → CUDA → CPU) via scripts/training/common.py.
#
# Usage:
#   scripts/training/run-all.sh
#   scripts/training/run-all.sh --version longevity@2024-06
#   nohup scripts/training/run-all.sh > train.log 2>&1 &
#
# Tweak per-model knobs (epochs, batch, trajectories) via env vars:
#   RLM_EPOCHS=1000 GFN_EPOCHS=2000 GFN_TRAJECTORIES=128 ENSEMBLE_NN_EPOCHS=500 \
#     scripts/training/run-all.sh

set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || dirname "$(dirname "$(dirname "$(realpath "$0")")")")"

# DOMAINS — space-separated list. Defaults to longevity for back-compat;
# pass `DOMAINS="longevity cancer rare-disease"` (or use `make train-all-domains`)
# for a multi-domain overnight run.
DOMAINS="${DOMAINS:-longevity}"
RECIPES="${RECIPES:-src/data/recipes.json}"

# Hyperparameters (env-overrideable; applied to every domain).
RLM_EPOCHS="${RLM_EPOCHS:-500}"
RLM_LR="${RLM_LR:-3e-4}"
RLM_BATCH="${RLM_BATCH:-512}"
GFN_EPOCHS="${GFN_EPOCHS:-1000}"
GFN_LR="${GFN_LR:-1e-3}"
GFN_TRAJECTORIES="${GFN_TRAJECTORIES:-64}"
GFN_K_MAX="${GFN_K_MAX:-8}"
ENSEMBLE_NN_EPOCHS="${ENSEMBLE_NN_EPOCHS:-500}"

START_ISO="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "============================================================"
echo " ppi training orchestrator"
echo " domains:  $DOMAINS"
echo " started:  $START_ISO"
echo "============================================================"

mkdir -p data/models/rlm data/models/gflownet data/models/ensemble

stage() {
  local name="$1"; shift
  local t0; t0="$(date +%s)"
  echo ""
  echo "[$(date +%H:%M:%S)] → $name"
  "$@"
  local t1; t1="$(date +%s)"
  echo "[$(date +%H:%M:%S)] ✓ $name  (elapsed: $((t1 - t0))s)"
}

declare -a SUMMARY=()

for DOMAIN in $DOMAINS; do
  VERSION="${DOMAIN}@2024-06"
  TRAIN="src/data/proteins.${DOMAIN}.v2024-06-train.json"
  EVAL="src/data/proteins.${DOMAIN}.v2024-12-eval.json"
  RLM_OUT="data/models/rlm/scores.rlm.${VERSION}.json"
  GFN_OUT="data/models/gflownet/scores.gflownet.${VERSION}.json"
  ENS_OUT="data/models/ensemble/weights.ensemble.${VERSION}.json"

  if [[ ! -f "$TRAIN" || ! -f "$EVAL" ]]; then
    echo "⚠ skipping $DOMAIN: $TRAIN or $EVAL missing — run \`make aggregate-$DOMAIN\` first"
    continue
  fi

  echo ""
  echo "------------------------------------------------------------"
  echo " domain: $DOMAIN  ($VERSION)"
  echo "------------------------------------------------------------"

  (
    cd scripts/training

    stage "[$DOMAIN] GNRE" python3 rlm.py \
      --train "../../$TRAIN" \
      --eval "../../$EVAL" \
      --recipes "../../$RECIPES" \
      --out "../../$RLM_OUT" \
      --epochs "$RLM_EPOCHS" \
      --lr "$RLM_LR" \
      --batch-size "$RLM_BATCH"

    stage "[$DOMAIN] GFlowNet" python3 gflownet.py \
      --train "../../$TRAIN" \
      --eval "../../$EVAL" \
      --recipes "../../$RECIPES" \
      --out "../../$GFN_OUT" \
      --epochs "$GFN_EPOCHS" \
      --lr "$GFN_LR" \
      --trajectories "$GFN_TRAJECTORIES" \
      --k-max "$GFN_K_MAX"

    stage "[$DOMAIN] Ensemble" python3 ensemble.py \
      --train "../../$TRAIN" \
      --eval "../../$EVAL" \
      --rlm-scores "../../$RLM_OUT" \
      --gflownet-scores "../../$GFN_OUT" \
      --out "../../$ENS_OUT" \
      --nn-epochs "$ENSEMBLE_NN_EPOCHS"
  )

  SUMMARY+=("$DOMAIN: $RLM_OUT, $GFN_OUT, $ENS_OUT")
done

END_ISO="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo ""
echo "============================================================"
echo " all domains complete · finished: $END_ISO"
echo "============================================================"
for line in "${SUMMARY[@]}"; do
  echo "  $line"
done

echo ""
echo "Next: re-aggregate with --with-models so the snapshot picks up baked scores."
echo "  make ship-all      # full loop: aggregate-all → train-all → splice → verify-all"
