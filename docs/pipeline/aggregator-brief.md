# Offline Data Aggregator — Agent Brief

> Hand this verbatim to the aggregation agent. The app's runtime does not call
> any of these sources directly — it consumes the JSON artifacts you produce.

## Goal

For each `(domain, snapshotDate)` pair, emit:

1. `src/data/proteins.<domain>.<version>.json` — matches `ProteinDataset`
   (see `src/data/proteins.schema.ts`).
2. `src/data/idmap.<domain>.<version>.json` — matches `IdMap`.
3. Updated `src/data/datasets.manifest.json`.

Two snapshots per domain (**train + eval**) so the additions in eval serve as
held-out ground truth for temporal recovery.

## Domains

| domain         | seed targets                                                |
| -------------- | ----------------------------------------------------------- |
| `longevity`    | mTOR, sirtuin, IGF/FOXO, senescence, mitochondrial axes     |
| `cancer`       | DDR, RTK-MAPK, PI3K-AKT, cell-cycle, apoptosis              |
| `rare-disease` | lysosomal, ciliopathies, channelopathies, mito disease, DRS |

## Sources

PPI substrate (all domains):
- IntAct — monthly PSI-MITAB
- BioGRID — quarterly tagged release
- STRING — v11.5 / v12.0
- HuRI / HI-union — fixed reference (ORF-keyed)

Cancer overlays: COSMIC Cancer Gene Census (driver/oncogene tier), Reactome
cancer pathways, OncoKB (license permitting).

Rare-disease overlays: Orphanet / Orphadata ORPHApackets,
OMIM `morbidmap.txt`, ClinVar `variant_summary.txt.gz`, REPO4EU Zenodo dumps.

Structure / sequence: AlphaFold DB (URL + pLDDT), UniProt (accession, name,
aliases, length, 30-aa head snippet).

Identifier mapping: HuRI / hORFeome v8.1 (ORF↔symbol), HGNC aliases,
UniProt ID mapping, Ensembl stable IDs.

## Per-record (`ProteinRecord`)

`symbol`, `uniprot`, `name`, `aliases[]`, `orfIds[]`, `organism`,
`shortDescription`, `attributes[]` (use the controlled vocab — extend the
`AttributeKey` union when adding new ones), `structure.{alphafoldUrl, pdbIds[], length}`,
`partners[]` (each with `evidenceTypes[]` + `sources[]`), `scores`
(`l3?`, `cn?`, `aa?`, `ra?`, `af3?`, `esm?`, `rlm?`, `gflownet?`),
`sources[]`, `externalIds.{ensg, ensp, hgnc}`,
`domainRelevance.<domain>` blurb, `firstSeen` (ISO date).

## Per-dataset (`ProteinDataset`)

`domain`, `datasetVersion { label, snapshotDate, sources[] }`,
`evalCompanion` (train snapshots only), `edges[]` as
`{ a, b, sources[], firstSeen?, orfPairs?, scores? }` — undirected, deduped,
lex-sorted, `attributesVocabulary`, `proteinCount`, `generatedAt`.

## ID-map artifact (`IdMap`)

`{ version, snapshotDate, domain, bySymbol{ symbol → { uniprot, orfIds[], ensg, aliases[] } },
byOrf{ orf → symbol }, byUniprot, byEnsembl, aliases{ alias → symbol } }`.

## Manifest entries

```json
{
  "current": { "longevity": "...", "cancer": "...", "rare-disease": "..." },
  "pairs": [
    {
      "domain": "...",
      "trainVersion": "...",
      "trainPath": "src/data/proteins.<domain>.train.json",
      "evalVersion": "...",
      "evalPath": "src/data/proteins.<domain>.eval.json",
      "idmapPath": "src/data/idmap.<domain>.<version>.json",
      "generatedAt": "ISO"
    }
  ],
  "recipes": [{ "id": "...", "path": "src/data/recipes.json", "domain": "...", "version": "..." }]
}
```

## Hard rules

- **Determinism**: stable sort everywhere. Same inputs → byte-identical output.
- **Size**: ≤ 2 MB per file. If larger, split into index + `edges.*.json`.
- **Provenance**: every record AND every edge carries `sources[]`. No silent merges.
- **Fail closed**: when a source is unreachable, set `sources[].status = "skipped"`
  with a note. Never substitute mock/synthetic data.
- **Vocab discipline**: only emit `attributes[]` values present in `AttributeKey`.
  When you need a new one, propose the addition in your PR alongside the data.
