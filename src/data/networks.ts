/**
 * Illustrative sample subnetworks for the comparison surface.
 * Each focal protein has a small neighborhood of partner proteins drawn
 * from the literature (HuRI / IntAct / BioGRID style annotations).
 *
 * Per-method edge sets (L3 / AF3 / ESM) are stand-in confidence values
 * to demonstrate the comparison UX. These will be swapped for real
 * predictions when the production pipeline is wired in.
 */

export type Method = "l3" | "af3" | "esm";

export interface NodeData {
  id: string;
  label: string;
  /** UniProt-style annotation (illustrative) */
  role?: string;
  /** Marks the focal protein of the subnetwork */
  focal?: boolean;
}

export interface EdgeData {
  source: string;
  target: string;
  /** Per-method predicted confidence in [0, 1] */
  scores: Record<Method, number>;
  /** True if this edge is present in the experimental HuRI reference */
  experimental?: boolean;
}

export interface Subnetwork {
  id: string;
  focal: string;
  title: string;
  context: string;
  /** Optional longer-form description of how the focal protein contributes to longevity */
  longevity?: string;
  nodes: NodeData[];
  edges: EdgeData[];
}

const mk = (
  source: string,
  target: string,
  l3: number,
  af3: number,
  esm: number,
  experimental = false,
): EdgeData => ({ source, target, scores: { l3, af3, esm }, experimental });

// ---------- SIRT1 (aging) ----------
const sirt1: Subnetwork = {
  id: "sirt1",
  focal: "SIRT1",
  title: "SIRT1 — NAD+ deacetylase, longevity axis",
  context:
    "Sirtuin 1 sits at the intersection of metabolism, DNA repair and senescence. Its interactome neighborhood is dense with transcription factors and chromatin regulators.",
  longevity:
    "SIRT1 is an NAD+-dependent deacetylase whose activity declines with age as cellular NAD+ pools fall. By deacetylating substrates like p53, FOXO3, PGC-1α and NF-κB, it tunes stress resistance, mitochondrial biogenesis, inflammation and DNA-damage response — the same axes whose decline drives aging phenotypes. Pharmacological SIRT1 activators (e.g. STACs) and NAD+ precursors (NR, NMN) extend healthspan in mice; humans with higher SIRT1 expression show better metabolic aging markers. It is the canonical link between caloric restriction and longevity.",
  nodes: [
    { id: "SIRT1", label: "SIRT1", role: "Deacetylase", focal: true },
    { id: "TP53", label: "TP53", role: "Tumor suppressor" },
    { id: "FOXO3", label: "FOXO3", role: "Transcription factor" },
    { id: "FOXO1", label: "FOXO1", role: "Transcription factor" },
    { id: "PGC1A", label: "PGC1A", role: "Coactivator" },
    { id: "NFKB1", label: "NFKB1", role: "Transcription factor" },
    { id: "HIF1A", label: "HIF1A", role: "Hypoxia sensor" },
    { id: "PPARGC", label: "PPARG", role: "Nuclear receptor" },
    { id: "LKB1", label: "LKB1", role: "Kinase" },
    { id: "AMPK", label: "PRKAA1", role: "Kinase / AMPK" },
    { id: "MTOR", label: "MTOR", role: "Kinase" },
    { id: "EP300", label: "EP300", role: "Acetyltransferase" },
    { id: "HDAC1", label: "HDAC1", role: "Deacetylase" },
    { id: "KU70", label: "XRCC6", role: "DNA repair" },
    { id: "MYC", label: "MYC", role: "Transcription factor" },
    { id: "BRCA1", label: "BRCA1", role: "DNA repair" },
    { id: "ATM", label: "ATM", role: "Kinase / DDR" },
    { id: "NCOR1", label: "NCOR1", role: "Corepressor" },
    { id: "SREBF1", label: "SREBF1", role: "Lipid TF" },
    { id: "KAT2B", label: "KAT2B", role: "Acetyltransferase" },
    { id: "CLOCK", label: "CLOCK", role: "Circadian TF" },
    { id: "BMAL1", label: "ARNTL", role: "Circadian TF" },
  ],
  edges: [
    mk("SIRT1", "TP53", 0.96, 0.71, 0.62, true),
    mk("SIRT1", "FOXO3", 0.94, 0.55, 0.81, true),
    mk("SIRT1", "FOXO1", 0.88, 0.49, 0.74, true),
    mk("SIRT1", "PGC1A", 0.97, 0.68, 0.59, true),
    mk("SIRT1", "NFKB1", 0.83, 0.41, 0.65),
    mk("SIRT1", "HIF1A", 0.79, 0.34, 0.58),
    mk("SIRT1", "PPARGC", 0.86, 0.52, 0.61),
    mk("SIRT1", "LKB1", 0.74, 0.22, 0.49),
    mk("SIRT1", "EP300", 0.92, 0.61, 0.69, true),
    mk("SIRT1", "HDAC1", 0.71, 0.38, 0.55),
    mk("SIRT1", "KU70", 0.89, 0.43, 0.51, true),
    mk("SIRT1", "MYC", 0.66, 0.31, 0.72),
    mk("SIRT1", "NCOR1", 0.82, 0.27, 0.46),
    mk("SIRT1", "SREBF1", 0.77, 0.18, 0.39),
    mk("SIRT1", "KAT2B", 0.69, 0.44, 0.52),
    mk("SIRT1", "CLOCK", 0.81, 0.29, 0.63),
    mk("SIRT1", "BMAL1", 0.84, 0.33, 0.66, true),
    // Topological L3 paths picked up by neighbors-of-neighbors
    mk("FOXO3", "ATM", 0.78, 0.61, 0.55, true),
    mk("FOXO3", "AMPK", 0.71, 0.42, 0.48),
    mk("AMPK", "MTOR", 0.93, 0.58, 0.71, true),
    mk("LKB1", "AMPK", 0.95, 0.82, 0.77, true),
    mk("TP53", "BRCA1", 0.88, 0.72, 0.65, true),
    mk("TP53", "ATM", 0.91, 0.79, 0.71, true),
    mk("BRCA1", "ATM", 0.86, 0.74, 0.68, true),
    mk("EP300", "MYC", 0.74, 0.48, 0.56),
    mk("HDAC1", "EP300", 0.69, 0.41, 0.58),
    mk("CLOCK", "BMAL1", 0.98, 0.91, 0.86, true),
    mk("PGC1A", "PPARGC", 0.81, 0.55, 0.52),
    mk("NFKB1", "TP53", 0.72, 0.46, 0.51),
  ],
};

// ---------- FOXO3 (aging — most replicated longevity-associated gene) ----------
const foxo3: Subnetwork = {
  id: "foxo3",
  focal: "FOXO3",
  title: "FOXO3 — longevity-associated transcription factor",
  context:
    "FOXO3 is the most replicated human longevity-associated locus. Its interactome touches insulin signaling, autophagy and oxidative-stress response.",
  longevity:
    "FOXO3 variants are the most consistently replicated genetic association with human longevity, observed across centenarian cohorts in Okinawan, Ashkenazi, German, Italian and Chinese populations. As a forkhead-box transcription factor it sits downstream of the insulin/IGF-1 → PI3K → AKT axis: when growth signaling is low, AKT-mediated inhibition of FOXO3 is relieved and it enters the nucleus to upregulate antioxidant defense (SOD2, CAT), DNA repair (GADD45A), apoptosis of damaged cells (BIM, BCL2L11), cell-cycle arrest (p27/CDKN1B) and autophagy (BNIP3, ATG12). The orthologous pathway (daf-16) doubles lifespan in C. elegans — FOXO3 is the most evolutionarily conserved longevity gene we know of.",
  nodes: [
    { id: "FOXO3", label: "FOXO3", role: "Transcription factor", focal: true },
    { id: "AKT1", label: "AKT1", role: "Kinase" },
    { id: "SIRT1", label: "SIRT1", role: "Deacetylase" },
    { id: "SIRT3", label: "SIRT3", role: "Mito deacetylase" },
    { id: "ATM", label: "ATM", role: "Kinase / DDR" },
    { id: "PI3K", label: "PIK3CA", role: "Kinase" },
    { id: "IRS1", label: "IRS1", role: "Adapter" },
    { id: "IGF1R", label: "IGF1R", role: "Receptor" },
    { id: "BCL2L11", label: "BIM", role: "Apoptosis" },
    { id: "CDKN1B", label: "CDKN1B", role: "Cell cycle" },
    { id: "SOD2", label: "SOD2", role: "Antioxidant" },
    { id: "CAT", label: "CAT", role: "Antioxidant" },
    { id: "GADD45A", label: "GADD45A", role: "DDR" },
    { id: "BNIP3", label: "BNIP3", role: "Mitophagy" },
    { id: "ATG12", label: "ATG12", role: "Autophagy" },
    { id: "MTOR", label: "MTOR", role: "Kinase" },
    { id: "TSC1", label: "TSC1", role: "GAP" },
    { id: "TSC2", label: "TSC2", role: "GAP" },
    { id: "EP300", label: "EP300", role: "Acetyltransferase" },
    { id: "PRKAA1", label: "PRKAA1", role: "AMPK" },
  ],
  edges: [
    mk("FOXO3", "AKT1", 0.97, 0.88, 0.79, true),
    mk("FOXO3", "SIRT1", 0.94, 0.55, 0.81, true),
    mk("FOXO3", "SIRT3", 0.86, 0.42, 0.71, true),
    mk("FOXO3", "ATM", 0.78, 0.61, 0.55, true),
    mk("FOXO3", "BCL2L11", 0.89, 0.71, 0.62, true),
    mk("FOXO3", "CDKN1B", 0.83, 0.58, 0.49, true),
    mk("FOXO3", "SOD2", 0.92, 0.34, 0.66, true),
    mk("FOXO3", "CAT", 0.88, 0.31, 0.61, true),
    mk("FOXO3", "GADD45A", 0.81, 0.46, 0.53, true),
    mk("FOXO3", "BNIP3", 0.84, 0.28, 0.58),
    mk("FOXO3", "ATG12", 0.79, 0.25, 0.51),
    mk("FOXO3", "EP300", 0.77, 0.52, 0.64),
    mk("FOXO3", "PRKAA1", 0.71, 0.42, 0.48),
    mk("AKT1", "PI3K", 0.96, 0.91, 0.85, true),
    mk("PI3K", "IRS1", 0.93, 0.78, 0.72, true),
    mk("IRS1", "IGF1R", 0.95, 0.86, 0.79, true),
    mk("AKT1", "MTOR", 0.91, 0.77, 0.71, true),
    mk("AKT1", "TSC2", 0.84, 0.64, 0.59, true),
    mk("TSC1", "TSC2", 0.96, 0.92, 0.84, true),
    mk("TSC2", "MTOR", 0.88, 0.69, 0.61, true),
    mk("PRKAA1", "TSC2", 0.82, 0.51, 0.58, true),
    mk("PRKAA1", "MTOR", 0.93, 0.58, 0.71, true),
    mk("SIRT1", "EP300", 0.92, 0.61, 0.69, true),
    mk("SIRT3", "SOD2", 0.89, 0.44, 0.62, true),
  ],
};

// ---------- mTOR (aging — caloric restriction / rapamycin axis) ----------
const mtor: Subnetwork = {
  id: "mtor",
  focal: "MTOR",
  title: "MTOR — nutrient sensing and aging",
  context:
    "MTOR integrates nutrient, growth-factor and energy signals. The mTORC1/mTORC2 complexes anchor the rapamycin / caloric-restriction longevity axis.",
  longevity:
    "MTOR is the central nutrient sensor of the cell, assembled into two complexes (mTORC1 with RPTOR, mTORC2 with RICTOR) that drive protein synthesis, ribosome biogenesis and lipid synthesis while suppressing autophagy. Chronic mTORC1 activity accelerates cellular aging — accumulating damaged proteins, dysfunctional mitochondria and senescent cells. Inhibition by rapamycin is the single most robust pharmacological lifespan extender across species (yeast, worms, flies, mice — including when started in midlife), and dietary restriction extends lifespan largely by suppressing mTORC1. Human trials of rapalogs show improved immune function in the elderly. MTOR is the most actionable longevity target currently in clinical translation.",
  nodes: [
    { id: "MTOR", label: "MTOR", role: "Kinase", focal: true },
    { id: "RPTOR", label: "RPTOR", role: "mTORC1 scaffold" },
    { id: "RICTOR", label: "RICTOR", role: "mTORC2 scaffold" },
    { id: "MLST8", label: "MLST8", role: "mTORC subunit" },
    { id: "DEPTOR", label: "DEPTOR", role: "Inhibitor" },
    { id: "AKT1", label: "AKT1", role: "Kinase" },
    { id: "TSC1", label: "TSC1", role: "GAP" },
    { id: "TSC2", label: "TSC2", role: "GAP" },
    { id: "RHEB", label: "RHEB", role: "GTPase" },
    { id: "RAGA", label: "RRAGA", role: "GTPase" },
    { id: "PRKAA1", label: "PRKAA1", role: "AMPK" },
    { id: "S6K1", label: "RPS6KB1", role: "Kinase" },
    { id: "EIF4E", label: "EIF4E", role: "Translation" },
    { id: "EIF4EBP1", label: "EIF4EBP1", role: "Translation regulator" },
    { id: "ULK1", label: "ULK1", role: "Autophagy" },
    { id: "ATG13", label: "ATG13", role: "Autophagy" },
    { id: "FOXO3", label: "FOXO3", role: "TF" },
    { id: "SIRT1", label: "SIRT1", role: "Deacetylase" },
    { id: "PTEN", label: "PTEN", role: "Phosphatase" },
    { id: "IRS1", label: "IRS1", role: "Adapter" },
  ],
  edges: [
    mk("MTOR", "RPTOR", 0.98, 0.94, 0.87, true),
    mk("MTOR", "RICTOR", 0.97, 0.91, 0.84, true),
    mk("MTOR", "MLST8", 0.96, 0.92, 0.86, true),
    mk("MTOR", "DEPTOR", 0.85, 0.71, 0.61, true),
    mk("MTOR", "AKT1", 0.91, 0.77, 0.71, true),
    mk("MTOR", "RHEB", 0.94, 0.83, 0.74, true),
    mk("MTOR", "RAGA", 0.88, 0.66, 0.59, true),
    mk("MTOR", "S6K1", 0.95, 0.86, 0.79, true),
    mk("MTOR", "EIF4EBP1", 0.92, 0.81, 0.73, true),
    mk("MTOR", "ULK1", 0.86, 0.59, 0.64, true),
    mk("MTOR", "PRKAA1", 0.93, 0.58, 0.71, true),
    mk("MTOR", "SIRT1", 0.72, 0.31, 0.55),
    mk("TSC1", "TSC2", 0.96, 0.92, 0.84, true),
    mk("TSC2", "RHEB", 0.93, 0.78, 0.71, true),
    mk("AKT1", "TSC2", 0.84, 0.64, 0.59, true),
    mk("PRKAA1", "TSC2", 0.82, 0.51, 0.58, true),
    mk("S6K1", "EIF4EBP1", 0.79, 0.61, 0.55),
    mk("EIF4EBP1", "EIF4E", 0.94, 0.83, 0.76, true),
    mk("ULK1", "ATG13", 0.92, 0.79, 0.69, true),
    mk("FOXO3", "AKT1", 0.97, 0.88, 0.79, true),
    mk("PTEN", "AKT1", 0.91, 0.74, 0.68, true),
    mk("IRS1", "AKT1", 0.88, 0.71, 0.66, true),
  ],
};

// ---------- FGFR3 (bladder cancer pilot) ----------
const fgfr3: Subnetwork = {
  id: "fgfr3",
  focal: "FGFR3",
  title: "FGFR3 — rare urothelial carcinoma pilot",
  context:
    "Activating FGFR3 alterations (including FGFR3-TACC3 fusion) define a subset of rare bladder cancers. Mapping the interactome neighborhood may surface non-canonical co-factors for trial ideation.",
  longevity:
    "FGFR3 sits at the head of the canonical RTK → MAPK pipeline (FGFR3 → GRB2/SOS1 → HRAS → MAP2K1 → MAPK1) — the most-frequently activated oncogenic axis in bladder cancer (~75% of low-grade tumours carry FGFR3 mutations or the FGFR3-TACC3 fusion). Erdafitinib was the first FGFR-pathway inhibitor approved for urothelial carcinoma but resistance through PI3K-AKT and STAT3 emerges quickly. Recovering the full neighborhood (TACC3 scaffold + FGF1/2/9 ligands + STAT1/3 paracrine response) is the test for any RTK-MAPK-aware model. This subnetwork doubles as the ablation axis for plan §2's `rtk-mapk` recipe.",
  nodes: [
    { id: "FGFR3", label: "FGFR3", role: "RTK", focal: true },
    { id: "TACC3", label: "TACC3", role: "Spindle protein" },
    { id: "FGF1", label: "FGF1", role: "Ligand" },
    { id: "FGF2", label: "FGF2", role: "Ligand" },
    { id: "FGF9", label: "FGF9", role: "Ligand" },
    { id: "FRS2", label: "FRS2", role: "Adapter" },
    { id: "GRB2", label: "GRB2", role: "Adapter" },
    { id: "SOS1", label: "SOS1", role: "GEF" },
    { id: "HRAS", label: "HRAS", role: "GTPase" },
    { id: "MAPK1", label: "MAPK1", role: "Kinase / ERK2" },
    { id: "MAP2K1", label: "MAP2K1", role: "Kinase / MEK1" },
    { id: "PIK3CA", label: "PIK3CA", role: "Kinase" },
    { id: "AKT1", label: "AKT1", role: "Kinase" },
    { id: "STAT1", label: "STAT1", role: "TF" },
    { id: "STAT3", label: "STAT3", role: "TF" },
    { id: "PLCG1", label: "PLCG1", role: "Phospholipase" },
    { id: "CCND1", label: "CCND1", role: "Cyclin" },
    { id: "TP53", label: "TP53", role: "Tumor suppressor" },
    { id: "MYC", label: "MYC", role: "TF" },
    { id: "MTOR", label: "MTOR", role: "Kinase" },
    { id: "RB1", label: "RB1", role: "Tumor suppressor" },
  ],
  edges: [
    mk("FGFR3", "TACC3", 0.97, 0.83, 0.78, true),
    mk("FGFR3", "FGF1", 0.94, 0.91, 0.86, true),
    mk("FGFR3", "FGF2", 0.95, 0.89, 0.84, true),
    mk("FGFR3", "FGF9", 0.91, 0.82, 0.78, true),
    mk("FGFR3", "FRS2", 0.93, 0.74, 0.69, true),
    mk("FGFR3", "GRB2", 0.85, 0.61, 0.56),
    mk("FGFR3", "PLCG1", 0.78, 0.52, 0.61, true),
    mk("FGFR3", "STAT1", 0.74, 0.39, 0.55),
    mk("FGFR3", "STAT3", 0.81, 0.44, 0.62),
    mk("FGFR3", "PIK3CA", 0.83, 0.51, 0.66),
    mk("FRS2", "GRB2", 0.94, 0.82, 0.74, true),
    mk("GRB2", "SOS1", 0.96, 0.89, 0.81, true),
    mk("SOS1", "HRAS", 0.95, 0.87, 0.79, true),
    mk("HRAS", "MAP2K1", 0.91, 0.78, 0.72, true),
    mk("MAP2K1", "MAPK1", 0.97, 0.91, 0.85, true),
    mk("MAPK1", "MYC", 0.83, 0.62, 0.58),
    mk("MAPK1", "CCND1", 0.81, 0.59, 0.55),
    mk("PIK3CA", "AKT1", 0.96, 0.91, 0.85, true),
    mk("AKT1", "MTOR", 0.91, 0.77, 0.71, true),
    mk("TP53", "RB1", 0.86, 0.72, 0.65, true),
    mk("TP53", "MYC", 0.74, 0.51, 0.58),
    mk("CCND1", "RB1", 0.89, 0.76, 0.68, true),
    mk("STAT3", "MYC", 0.78, 0.49, 0.61),
    // Topology-discovered candidate edges (illustrative novel)
    mk("FGFR3", "MTOR", 0.72, 0.18, 0.34),
    mk("FGFR3", "MYC", 0.68, 0.21, 0.39),
    mk("TACC3", "CCND1", 0.66, 0.14, 0.31),
  ],
};

// ---------- TP53 (positive control) ----------
const tp53: Subnetwork = {
  id: "tp53",
  focal: "TP53",
  title: "TP53 — well-characterized positive control",
  context:
    "TP53 has one of the most thoroughly mapped interactomes. Useful as a sanity check: methods should recover its canonical partners.",
  longevity:
    "TP53 is the most-mutated gene in human cancer (mutations in >50% of all tumours) and a CGC tier-1 driver. Its interactome anchors the DDR axis: MDM2/MDM4 E3 ligases regulating stability, ATM/ATR/CHEK1/CHEK2 kinases relaying damage signals, BRCA1 in HR repair, BAX/BBC3 (PUMA) at the apoptotic threshold, EP300/SIRT1 at the acetyl-deacetyl switch. As a positive control, TP53 lets us audit each scorer family — any model that can't recover MDM2 + CDKN1A + BAX as TP53 partners has missed the canonical biology. Doubles as the substrate for plan §2's `dna-damage-response` recipe.",
  nodes: [
    { id: "TP53", label: "TP53", role: "Tumor suppressor", focal: true },
    { id: "MDM2", label: "MDM2", role: "E3 ligase" },
    { id: "MDM4", label: "MDM4", role: "Regulator" },
    { id: "CDKN1A", label: "CDKN1A", role: "Cell cycle" },
    { id: "BAX", label: "BAX", role: "Apoptosis" },
    { id: "BBC3", label: "BBC3", role: "Apoptosis / PUMA" },
    { id: "ATM", label: "ATM", role: "Kinase / DDR" },
    { id: "ATR", label: "ATR", role: "Kinase / DDR" },
    { id: "CHEK1", label: "CHEK1", role: "Kinase" },
    { id: "CHEK2", label: "CHEK2", role: "Kinase" },
    { id: "BRCA1", label: "BRCA1", role: "DDR" },
    { id: "EP300", label: "EP300", role: "Acetyltransferase" },
    { id: "SIRT1", label: "SIRT1", role: "Deacetylase" },
    { id: "USP7", label: "USP7", role: "Deubiquitinase" },
    { id: "MYC", label: "MYC", role: "TF" },
  ],
  edges: [
    mk("TP53", "MDM2", 0.99, 0.96, 0.91, true),
    mk("TP53", "MDM4", 0.94, 0.88, 0.79, true),
    mk("TP53", "CDKN1A", 0.97, 0.81, 0.74, true),
    mk("TP53", "BAX", 0.93, 0.71, 0.66, true),
    mk("TP53", "BBC3", 0.91, 0.68, 0.62, true),
    mk("TP53", "ATM", 0.91, 0.79, 0.71, true),
    mk("TP53", "ATR", 0.86, 0.71, 0.64, true),
    mk("TP53", "CHEK2", 0.88, 0.74, 0.66, true),
    mk("TP53", "BRCA1", 0.88, 0.72, 0.65, true),
    mk("TP53", "EP300", 0.92, 0.81, 0.71, true),
    mk("TP53", "SIRT1", 0.96, 0.71, 0.62, true),
    mk("TP53", "USP7", 0.89, 0.66, 0.58, true),
    mk("MDM2", "MDM4", 0.94, 0.86, 0.78, true),
    mk("MDM2", "USP7", 0.91, 0.74, 0.66, true),
    mk("ATM", "CHEK2", 0.93, 0.81, 0.71, true),
    mk("ATR", "CHEK1", 0.94, 0.83, 0.73, true),
    mk("BRCA1", "ATM", 0.86, 0.74, 0.68, true),
    mk("EP300", "MYC", 0.74, 0.48, 0.56),
  ],
};

// ---------- PKD1 (rare disease — ciliopathy / ADPKD) ----------
const pkd1: Subnetwork = {
  id: "pkd1",
  focal: "PKD1",
  title: "PKD1 — autosomal dominant polycystic kidney disease",
  context:
    "PKD1 (polycystin-1) forms a heteromeric complex with PKD2 (polycystin-2) at the primary cilium; loss-of-function variants cause ~85% of ADPKD. The neighborhood couples ciliary trafficking (BBS1/BBS2/IFT88) to channel activity.",
  longevity:
    "Autosomal dominant polycystic kidney disease (ADPKD) affects ~1/500 people; PKD1 mutations account for ~85% of cases (PKD2 ~15%). The PKD1/PKD2 polycystin complex localizes to the primary cilium where it senses fluid flow and regulates Ca²⁺ entry. Recovery of PKD1↔PKD2 + the BBSome ciliary scaffolds (BBS1/BBS2) + IFT-B core (IFT88/CEP290) is the test for any model's grasp of organelle-trafficking biology — directly relevant to tolvaptan-class drug repurposing across ciliopathies.",
  nodes: [
    { id: "PKD1", label: "PKD1", role: "Polycystin-1", focal: true },
    { id: "PKD2", label: "PKD2", role: "Polycystin-2 / TRPP2" },
    { id: "BBS1", label: "BBS1", role: "BBSome subunit" },
    { id: "BBS2", label: "BBS2", role: "BBSome subunit" },
    { id: "CEP290", label: "CEP290", role: "Transition-zone hub" },
    { id: "IFT80", label: "IFT80", role: "IFT-B complex" },
    { id: "IFT88", label: "IFT88", role: "IFT-B complex" },
  ],
  edges: [
    mk("PKD1", "PKD2", 0.96, 0.84, 0.77, true),
    mk("BBS1", "BBS2", 0.94, 0.81, 0.72, true),
    mk("BBS1", "CEP290", 0.76, 0.58, 0.55, true),
    mk("BBS2", "CEP290", 0.71, 0.52, 0.49, true),
    mk("IFT80", "IFT88", 0.91, 0.74, 0.69, true),
    mk("IFT88", "CEP290", 0.73, 0.51, 0.55, true),
    mk("PKD1", "IFT88", 0.62, 0.34, 0.46),
    mk("PKD2", "BBS1", 0.59, 0.31, 0.43),
  ],
};

// ---------- LAMP1 (rare disease — lysosomal storage) ----------
const lamp1: Subnetwork = {
  id: "lamp1",
  focal: "LAMP1",
  title: "LAMP1 — lysosomal membrane scaffold",
  context:
    "LAMP1/LAMP2 form the dominant glycoprotein scaffold of the lysosomal membrane; their interactome includes the soluble hydrolases (GBA1, HEXA, GLA, IDS, ARSA) whose deficiencies cause >50 Mendelian lysosomal storage disorders.",
  longevity:
    "Lysosomal storage disorders (LSDs) collectively affect ~1/7,700 births (Gaucher, Tay-Sachs, Fabry, Hunter, MLD…). LAMP1/LAMP2 form the structural scaffold; soluble hydrolases (GBA1, HEXA, GLA, IDS, ARSA) sit inside the lumen and recycle through the LAMP-rich membrane. Enzyme replacement therapy (ERT) is the standard of care for several LSDs but blood-brain barrier penetration limits CNS disease. Recovering LAMP1↔LAMP2 + the hydrolase cluster + GBA1's link to Parkinson risk modifies the model's understanding of organelle-resident proteins.",
  nodes: [
    { id: "LAMP1", label: "LAMP1", role: "Lysosomal scaffold", focal: true },
    { id: "LAMP2", label: "LAMP2", role: "Lysosomal scaffold" },
    { id: "GBA1", label: "GBA1", role: "Glucocerebrosidase" },
    { id: "HEXA", label: "HEXA", role: "β-hexosaminidase A" },
    { id: "GLA", label: "GLA", role: "α-galactosidase A" },
    { id: "IDS", label: "IDS", role: "Iduronate-2-sulfatase" },
    { id: "ARSA", label: "ARSA", role: "Arylsulfatase A" },
  ],
  edges: [
    mk("LAMP1", "LAMP2", 0.92, 0.78, 0.71, true),
    mk("GBA1", "LAMP1", 0.66, 0.35, 0.48, true),
    mk("GLA", "LAMP1", 0.61, 0.31, 0.44),
    mk("HEXA", "LAMP1", 0.64, 0.33, 0.46, true),
    mk("IDS", "LAMP1", 0.59, 0.29, 0.43),
    mk("GBA1", "HEXA", 0.58, 0.27, 0.41),
    mk("ARSA", "HEXA", 0.62, 0.31, 0.44),
  ],
};

// ---------- OPA1 (rare disease — mitochondrial dynamics) ----------
const opa1: Subnetwork = {
  id: "opa1",
  focal: "OPA1",
  title: "OPA1 — dominant optic atrophy / mitochondrial fusion",
  context:
    "OPA1 drives inner-mitochondrial-membrane fusion; mutations cause dominant optic atrophy (DOA). Pairs with MFN2 on the outer membrane; POLG and TFAM run mtDNA maintenance.",
  longevity:
    "OPA1 mutations cause dominant optic atrophy (the most common inherited optic neuropathy, ~1/35,000) by impairing inner-mitochondrial-membrane fusion. MFN2 (outer-membrane fusion) coordinates with OPA1 and is itself mutated in Charcot-Marie-Tooth 2A. POLG (mtDNA polymerase γ) and TFAM (mtDNA transcription factor A) anchor the mtDNA-maintenance arm — POLG mutations underlie Alpers' syndrome and PEO. Recovering OPA1↔MFN2 + POLG↔TFAM tests the model's grasp of dual-genome organelle biology, increasingly relevant for senescence + age-related neurodegeneration.",
  nodes: [
    { id: "OPA1", label: "OPA1", role: "Inner-membrane fusion", focal: true },
    { id: "MFN2", label: "MFN2", role: "Outer-membrane fusion" },
    { id: "POLG", label: "POLG", role: "mtDNA polymerase γ" },
    { id: "TFAM", label: "TFAM", role: "mtDNA transcription factor" },
  ],
  edges: [
    mk("MFN2", "OPA1", 0.88, 0.69, 0.64, true),
    mk("OPA1", "POLG", 0.54, 0.31, 0.43),
    mk("POLG", "TFAM", 0.85, 0.61, 0.62, true),
    mk("MFN2", "POLG", 0.49, 0.27, 0.38),
  ],
};

export const SUBNETWORKS: Subnetwork[] = [sirt1, foxo3, mtor, fgfr3, tp53, pkd1, lamp1, opa1];

export const METHODS: { id: Method; label: string; sublabel: string }[] = [
  { id: "l3", label: "L3-Topology", sublabel: "Topological inference" },
  { id: "af3", label: "AlphaFold 3", sublabel: "Structural baseline" },
  { id: "esm", label: "ESM-2", sublabel: "Sequence-embedding baseline" },
];

/** Aggregate illustrative metrics for the metrics strip */
export function metricsFor(net: Subnetwork) {
  const totalExp = net.edges.filter((e) => e.experimental).length;
  const stats = (method: Method, threshold: number) => {
    const predicted = net.edges.filter((e) => e.scores[method] >= threshold);
    const tp = predicted.filter((e) => e.experimental).length;
    const precision = predicted.length ? tp / predicted.length : 0;
    const recall = totalExp ? tp / totalExp : 0;
    return { predicted: predicted.length, precision, recall };
  };
  return {
    l3: { ...stats("l3", 0.7), latencyMs: 42 },
    af3: { ...stats("af3", 0.7), latencyMs: 3100 },
    esm: { ...stats("esm", 0.7), latencyMs: 180 },
  };
}
