# teamnamelongevity — convenience targets for the Lovable + Rust monorepo.
#
# Front-end (Lovable / TanStack Start on Cloudflare Workers via Vite) lives
# alongside the Rust aggregator workspace. Common workflows:
#
#   make dev                  # boot the Vite dev server on http://localhost:5173
#   make aggregate-with-huri  # re-run the Rust pipeline against seed + HuRI/HGNC
#   make verify               # re-hash every input/output vs the proof bundle
#   make reproduce            # rebuild, prove byte-identical to the proof bundle
#   make test                 # cargo test + tsc --noEmit
#
# First-time setup is `make install` then `make dev`.

.DEFAULT_GOAL := help

# Pin the canonical snapshot version so verify/reproduce targets are flag-free.
VERSION ?= longevity@2024-06

NODE_BIN := $(shell command -v node 2>/dev/null)
NPM      := $(shell command -v npm 2>/dev/null)
CARGO    := $(shell command -v cargo 2>/dev/null)

.PHONY: help
help:
	@awk 'BEGIN {FS = ":.*##"; printf "Targets:\n"} \
	      /^[a-zA-Z_-]+:.*?##/ {printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# ---------- frontend ----------

node_modules: package.json
	@test -n "$(NPM)" || (echo "npm not found; install Node first" && exit 1)
	$(NPM) install
	@touch node_modules

.PHONY: install
install: node_modules ## Install Node deps via npm

.PHONY: demo
demo: node_modules ## One-command quickstart — installs deps + boots the Vite dev server
	@echo "▶ Vite will print the actual port (usually 8080–8083) — open the URL shown below."
	$(NPM) run dev

.PHONY: dev
dev: node_modules ## Run Vite dev server (default http://localhost:5173)
	$(NPM) run dev

.PHONY: build
build: node_modules ## Production build for Cloudflare Workers
	$(NPM) run build

.PHONY: preview
preview: node_modules ## Preview the production build locally
	$(NPM) run preview

.PHONY: lint
lint: node_modules ## ESLint
	$(NPM) run lint

.PHONY: format
format: node_modules ## Prettier
	$(NPM) run format

.PHONY: typecheck
typecheck: node_modules ## tsc --noEmit (no JS emitted)
	npx tsc --noEmit

# ---------- Rust aggregator ----------

.PHONY: build-rust
build-rust: ## Compile the Rust workspace
	$(CARGO) build --workspace

.PHONY: serve
serve: ## Boot ppi-server (axum) on http://127.0.0.1:3000 — serves snapshots + CSV exports + neighborhood subgraphs
	$(CARGO) run --release --bin ppi-server -- --bind 127.0.0.1:3000

.PHONY: aggregate
aggregate: ## Aggregate longevity (seed only) — alias for aggregate-longevity
	$(CARGO) run --quiet --bin ppi -- aggregate --domain longevity

.PHONY: aggregate-longevity aggregate-cancer aggregate-rare-disease
aggregate-longevity: ## Aggregate longevity domain
	$(CARGO) run --quiet --bin ppi -- aggregate --domain longevity
aggregate-cancer: ## Aggregate cancer domain
	$(CARGO) run --quiet --bin ppi -- aggregate --domain cancer
aggregate-rare-disease: ## Aggregate rare-disease domain
	$(CARGO) run --quiet --bin ppi -- aggregate --domain rare-disease

.PHONY: aggregate-with-huri
aggregate-with-huri: ## Aggregate longevity + HuRI/HGNC enrichment + model splice (if models trained)
	$(CARGO) run --quiet --bin ppi -- aggregate --domain longevity --with-huri --with-models

.PHONY: aggregate-all
aggregate-all: aggregate-longevity aggregate-cancer aggregate-rare-disease ## Aggregate all 3 domains in sequence

.PHONY: verify
verify: ## Verify the published snapshot against its proof bundle (default: VERSION)
	./scripts/verify-snapshot.sh $(VERSION)

.PHONY: verify-all
verify-all: ## Verify proof bundles for all 3 domains
	@for d in longevity cancer rare-disease; do \
	  echo "→ verify $$d@2024-06"; \
	  ./scripts/verify-snapshot.sh "$$d@2024-06" || exit 1; \
	done

.PHONY: verify-partner-parity
verify-partner-parity: ## Compare our Production-NN scores against the partner reference fixture for ENSG00000165370. Requires `make dev` running on :5173 (override with PPI_DEV_URL).
	node scripts/verify-partner-parity.mjs

.PHONY: reproduce
reproduce: ## Re-run aggregator + prove byte-identical to the proof bundle (default: VERSION)
	./scripts/reproduce-snapshot.sh $(VERSION)

.PHONY: reproduce-all
reproduce-all: ## Reproduce + byte-verify all 3 domains
	@for d in longevity cancer rare-disease; do \
	  echo "→ reproduce $$d@2024-06"; \
	  ./scripts/reproduce-snapshot.sh "$$d@2024-06" || exit 1; \
	done

# ---------- data + seeds ----------

.PHONY: seed
seed: ## Re-extract longevity seed JSON from src/data/{networks,uniprot,proteins}.ts
	node scripts/extract-longevity-seed.mjs

.PHONY: patch-ensembl
patch-ensembl: ## Populate per-domain byEnsembl + universal HGNC ENSG→symbol map from HGNC complete-set
	node scripts/patch-ensembl-idmap.mjs
	node scripts/build-universal-ensg-map.mjs

.PHONY: fetch-upstream
fetch-upstream: ## Download HuRI / STRING v12.0 / HGNC caches (skips if present)
	@mkdir -p data/cache/huri/HI-union data/cache/string/v12.0 data/cache/hgnc/2026-05
	@if [ ! -f data/cache/huri/HI-union/HI-union.tsv ]; then \
	  echo "→ HuRI HI-union"; \
	  curl -ksSL --fail -o data/cache/huri/HI-union/HI-union.tsv \
	    'https://www.interactome-atlas.org/data/HI-union.tsv'; \
	  shasum -a 256 data/cache/huri/HI-union/HI-union.tsv \
	    > data/cache/huri/HI-union/HI-union.tsv.sha256; \
	fi
	@if [ ! -f data/cache/string/v12.0/9606.protein.links.v12.0.txt.gz ]; then \
	  echo "→ STRING v12.0 human links"; \
	  curl -sSL --fail -o data/cache/string/v12.0/9606.protein.links.v12.0.txt.gz \
	    'https://stringdb-downloads.org/download/protein.links.v12.0/9606.protein.links.v12.0.txt.gz'; \
	  shasum -a 256 data/cache/string/v12.0/9606.protein.links.v12.0.txt.gz \
	    > data/cache/string/v12.0/9606.protein.links.v12.0.txt.gz.sha256; \
	fi
	@if [ ! -f data/cache/string/v12.0/9606.protein.info.v12.0.txt.gz ]; then \
	  echo "→ STRING v12.0 human protein info"; \
	  curl -sSL --fail -o data/cache/string/v12.0/9606.protein.info.v12.0.txt.gz \
	    'https://stringdb-downloads.org/download/protein.info.v12.0/9606.protein.info.v12.0.txt.gz'; \
	  shasum -a 256 data/cache/string/v12.0/9606.protein.info.v12.0.txt.gz \
	    > data/cache/string/v12.0/9606.protein.info.v12.0.txt.gz.sha256; \
	fi
	@if [ ! -f data/cache/hgnc/2026-05/hgnc_complete_set.txt ]; then \
	  echo "→ HGNC complete_set"; \
	  curl -sSL --fail -o data/cache/hgnc/2026-05/hgnc_complete_set.txt \
	    'https://storage.googleapis.com/public-download-files/hgnc/tsv/tsv/hgnc_complete_set.txt'; \
	  shasum -a 256 data/cache/hgnc/2026-05/hgnc_complete_set.txt \
	    > data/cache/hgnc/2026-05/hgnc_complete_set.txt.sha256; \
	fi
	@echo "✓ upstream caches in place"

# ---------- ML training (RLM, GFlowNet, ensemble) ----------

.PHONY: train-deps
train-deps: ## Install Python ML deps into the active env
	python3 -m pip install -r scripts/training/requirements.txt

.PHONY: train-rlm
train-rlm: ## Train the GNRE edge model — graph-neighborhood recursive encoder, formerly "Recursive LM" (PyTorch + MPS)
	cd scripts/training && python3 rlm.py \
	  --train ../../src/data/proteins.longevity.v2024-06-train.json \
	  --eval ../../src/data/proteins.longevity.v2024-12-eval.json \
	  --recipes ../../src/data/recipes.json \
	  --out ../../data/models/rlm/scores.rlm.$(VERSION).json

.PHONY: train-gflownet
train-gflownet: ## Train the trajectory-balance GFlowNet
	cd scripts/training && python3 gflownet.py \
	  --train ../../src/data/proteins.longevity.v2024-06-train.json \
	  --eval ../../src/data/proteins.longevity.v2024-12-eval.json \
	  --recipes ../../src/data/recipes.json \
	  --out ../../data/models/gflownet/scores.gflownet.$(VERSION).json

.PHONY: train-ensemble
train-ensemble: ## Fit logistic + NN-gating ensemble (requires rlm + gflownet outputs)
	cd scripts/training && python3 ensemble.py \
	  --train ../../src/data/proteins.longevity.v2024-06-train.json \
	  --eval ../../src/data/proteins.longevity.v2024-12-eval.json \
	  --rlm-scores ../../data/models/rlm/scores.rlm.$(VERSION).json \
	  --gflownet-scores ../../data/models/gflownet/scores.gflownet.$(VERSION).json \
	  --out ../../data/models/ensemble/weights.ensemble.$(VERSION).json

.PHONY: train-overnight
train-overnight: ## Sequential RLM → GFlowNet → Ensemble for the default VERSION (use DOMAINS env to override)
	./scripts/training/run-all.sh

.PHONY: train-all-domains
train-all-domains: ## Train all 3 domains' models overnight (one VERSION per domain × 3 models)
	DOMAINS="longevity cancer rare-disease" ./scripts/training/run-all.sh

.PHONY: ship-all
ship-all: aggregate-all train-all-domains ## Full pipeline: aggregate every domain + train every model, then re-aggregate with models spliced
	@for d in longevity cancer rare-disease; do \
	  echo "→ re-aggregate $$d with --with-models"; \
	  $(CARGO) run --quiet --bin ppi -- aggregate --domain "$$d" --with-models || exit 1; \
	done
	@$(MAKE) --no-print-directory verify-all

.PHONY: clean-models
clean-models: ## Remove trained model artifacts
	rm -rf data/models

# ---------- deploy ----------

.PHONY: deploy-preview
deploy-preview: node_modules ## Build for production + preview locally on Cloudflare runtime
	$(NPM) run build
	npx wrangler dev

.PHONY: deploy
deploy: node_modules ## Build + deploy to Cloudflare Workers (requires `wrangler login`)
	$(NPM) run build
	npx wrangler deploy

.PHONY: deploy-zip
deploy-zip: node_modules ## Build the static bundle into a zip for hackathon submission
	$(NPM) run build
	@mkdir -p dist-zip
	@cd dist && zip -qr ../dist-zip/teamnamelongevity-$$(date +%Y%m%d-%H%M).zip . && cd ..
	@ls -lh dist-zip/ | tail -1

# ---------- tests ----------

.PHONY: test
test: test-rust typecheck ## Run cargo test + tsc --noEmit

.PHONY: test-rust
test-rust: ## cargo test --workspace
	$(CARGO) test --workspace

# ---------- housekeeping ----------

.PHONY: clean
clean: ## Remove build artifacts (target/, node_modules/)
	rm -rf target node_modules

.PHONY: clean-snapshots
clean-snapshots: ## Remove emitted snapshot JSONs (regenerable via `make aggregate-with-huri`)
	rm -f src/data/proteins.longevity.*.json \
	      src/data/idmap.longevity.*.json \
	      src/data/proof.longevity.*.json
