/**
 * Focal-protein roster for the `/benchmarks` picker.
 *
 * This is the only curated-by-hand seed for the page now — the protein
 * neighborhood, scores, partners and edges all come from the eval snapshot
 * via `selectFocalNetwork` in `src/lib/explorer/snapshot-subnetwork.ts`.
 *
 * What lives here:
 *   - the focal symbol + which domain's snapshot it lives in
 *   - the canonical UniProt accession (so the Mol* AlphaFold panel works)
 *   - the editorial relevance blurb shown above the comparison panels
 *
 * Edits here update the picker; no Rust pipeline rerun required.
 */
import type { Domain } from "./proteins.schema";

export interface FocalEntry {
  /** Canonical gene symbol — must exist in the snapshot for `domain`. */
  symbol: string;
  domain: Domain;
  /** UniProt accession — used by the Mol* AlphaFold embed. */
  uniprot: string;
  /** Short tag rendered in the relevance sub-label (e.g. "Aging pilot"). */
  pilotLabel: string;
  /** One-line tooltip caption for the structure viewer. */
  caption: string;
  /**
   * Editorial paragraph rendered above the comparison surface. The snapshot
   * predates `domainRelevance` population so this lives here for now; once
   * the aggregator pipes `domainRelevance` end-to-end this field can move.
   */
  relevance: string;
}

export const FOCALS: FocalEntry[] = [
  {
    symbol: "SIRT1",
    domain: "longevity",
    uniprot: "Q96EB6",
    pilotLabel: "Aging pilot",
    caption: "Sirtuin 1 — NAD+-dependent deacetylase",
    relevance:
      "SIRT1 is an NAD+-dependent deacetylase whose activity declines with age as cellular NAD+ pools fall. By deacetylating substrates like p53, FOXO3, PGC-1α and NF-κB, it tunes stress resistance, mitochondrial biogenesis, inflammation and DNA-damage response — the same axes whose decline drives aging phenotypes. Pharmacological SIRT1 activators (STACs) and NAD+ precursors (NR, NMN) extend healthspan in mice; humans with higher SIRT1 expression show better metabolic aging markers. Canonical link between caloric restriction and longevity.",
  },
  {
    symbol: "FOXO3",
    domain: "longevity",
    uniprot: "O43524",
    pilotLabel: "Aging pilot",
    caption: "Forkhead box O3 — longevity-associated TF",
    relevance:
      "FOXO3 variants are the most consistently replicated genetic association with human longevity, observed across centenarian cohorts in Okinawan, Ashkenazi, German, Italian and Chinese populations. As a forkhead-box TF it sits downstream of insulin/IGF-1 → PI3K → AKT: when growth signaling drops, AKT inhibition of FOXO3 is relieved and it upregulates antioxidant defense (SOD2, CAT), DNA repair (GADD45A), apoptosis of damaged cells (BIM, BCL2L11), cell-cycle arrest (p27/CDKN1B) and autophagy (BNIP3, ATG12). The orthologous daf-16 doubles lifespan in C. elegans.",
  },
  {
    symbol: "MTOR",
    domain: "longevity",
    uniprot: "P42345",
    pilotLabel: "Aging pilot",
    caption: "Mechanistic target of rapamycin kinase",
    relevance:
      "MTOR is the central nutrient sensor of the cell, assembled into two complexes (mTORC1 with RPTOR, mTORC2 with RICTOR) that drive protein synthesis, ribosome biogenesis and lipid synthesis while suppressing autophagy. Chronic mTORC1 activity accelerates cellular aging — damaged proteins, dysfunctional mitochondria, senescent cells accumulate. Rapamycin is the single most robust pharmacological lifespan extender across species (yeast, worms, flies, mice — even started in midlife). Most actionable longevity target currently in clinical translation.",
  },
  {
    symbol: "FGFR3",
    domain: "cancer",
    uniprot: "P22607",
    pilotLabel: "Cancer pilot",
    caption: "Fibroblast growth factor receptor 3",
    relevance:
      "FGFR3 sits at the head of the canonical RTK → MAPK pipeline (FGFR3 → GRB2/SOS1 → HRAS → MAP2K1 → MAPK1) — the most-frequently activated oncogenic axis in bladder cancer (~75% of low-grade tumours). Erdafitinib was the first FGFR-pathway inhibitor approved for urothelial carcinoma; resistance through PI3K-AKT and STAT3 emerges quickly. Recovering the full neighborhood (TACC3 scaffold + FGF1/2/9 ligands + STAT1/3 paracrine response) tests RTK-MAPK-aware models. Doubles as the substrate for the rtk-mapk recipe.",
  },
  {
    symbol: "TP53",
    domain: "cancer",
    uniprot: "P04637",
    pilotLabel: "Cancer pilot",
    caption: "Cellular tumor antigen p53",
    relevance:
      "TP53 is the most-mutated gene in human cancer (mutations in >50% of tumours) and a CGC tier-1 driver. Its interactome anchors DDR: MDM2/MDM4 E3 ligases regulating stability, ATM/ATR/CHEK1/CHEK2 kinases relaying damage signals, BRCA1 in HR repair, BAX/BBC3 (PUMA) at the apoptotic threshold, EP300/SIRT1 at the acetyl-deacetyl switch. As a positive control, TP53 lets us audit each scorer family — any model that can't recover MDM2 + CDKN1A + BAX as TP53 partners has missed canonical biology. Doubles as the substrate for the dna-damage-response recipe.",
  },
  {
    symbol: "PKD1",
    domain: "rare-disease",
    uniprot: "P98161",
    pilotLabel: "Rare-disease pilot",
    caption: "Polycystin-1 — ADPKD",
    relevance:
      "Autosomal dominant polycystic kidney disease (ADPKD) affects ~1/500 people; PKD1 mutations account for ~85% of cases (PKD2 ~15%). The PKD1/PKD2 polycystin complex localizes to the primary cilium where it senses fluid flow and regulates Ca²⁺ entry. Recovery of PKD1↔PKD2 + the BBSome ciliary scaffolds (BBS1/BBS2) + IFT-B core (IFT88/CEP290) tests any model's grasp of organelle-trafficking biology — directly relevant to tolvaptan-class drug repurposing across ciliopathies.",
  },
  {
    symbol: "LAMP1",
    domain: "rare-disease",
    uniprot: "P11279",
    pilotLabel: "Rare-disease pilot",
    caption: "Lysosomal-associated membrane protein 1",
    relevance:
      "Lysosomal storage disorders (LSDs) collectively affect ~1/7,700 births (Gaucher, Tay-Sachs, Fabry, Hunter, MLD…). LAMP1/LAMP2 form the structural scaffold; soluble hydrolases (GBA1, HEXA, GLA, IDS, ARSA) sit inside the lumen and recycle through the LAMP-rich membrane. Enzyme replacement therapy (ERT) is the standard of care for several LSDs but blood-brain barrier penetration limits CNS disease. Recovering LAMP1↔LAMP2 + the hydrolase cluster + GBA1's link to Parkinson risk modifies the model's understanding of organelle-resident proteins.",
  },
  {
    symbol: "OPA1",
    domain: "rare-disease",
    uniprot: "O60313",
    pilotLabel: "Rare-disease pilot",
    caption: "Optic atrophy 1 — mitochondrial fusion",
    relevance:
      "OPA1 mutations cause dominant optic atrophy (the most common inherited optic neuropathy, ~1/35,000) by impairing inner-mitochondrial-membrane fusion. MFN2 (outer-membrane fusion) coordinates with OPA1 and is itself mutated in Charcot-Marie-Tooth 2A. POLG (mtDNA polymerase γ) and TFAM (mtDNA transcription factor A) anchor mtDNA maintenance — POLG mutations underlie Alpers' syndrome and PEO. Recovers dual-genome organelle biology — increasingly relevant for senescence + age-related neurodegeneration.",
  },
];

export function focalById(focal: string): FocalEntry | undefined {
  return FOCALS.find((f) => f.symbol === focal);
}
