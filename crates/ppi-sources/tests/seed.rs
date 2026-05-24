//! End-to-end synthesis from the committed seed JSON. Validates the produced
//! datasets against every invariant gate.

use std::path::PathBuf;

use ppi_invariants::check_all;
use ppi_sources::{seed_orf_for, synthesize_longevity, SynthOptions};

fn seed_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../data/seed/longevity-seed.json")
}

#[test]
fn synthesizes_train_and_eval() {
    let opts = SynthOptions {
        train_label: "longevity@2024-06",
        train_date: "2024-06-15",
        eval_label: "longevity@2024-12",
        eval_date: "2024-12-01",
        eval_companion_label: "longevity@2024-12",
        train_drop_fraction: 0.18,
        generated_at: "2024-12-01T00:00:00Z",
    };
    let synth = synthesize_longevity(&seed_path(), opts).expect("synthesize");

    assert_eq!(synth.train.proteins.len(), 49);
    assert_eq!(synth.eval.proteins.len(), 49);

    // Eval has all 66 deduplicated edges; train drops 18% (= 11 edges).
    assert_eq!(synth.eval.edges.len(), 66);
    assert!(
        synth.train.edges.len() < synth.eval.edges.len(),
        "train should have fewer edges than eval"
    );
    assert_eq!(synth.train.edges.len(), 66 - (0.18_f64 * 66.0).floor() as usize);

    assert_eq!(
        synth.train.eval_companion.as_deref(),
        Some("longevity@2024-12")
    );
    assert!(synth.eval.eval_companion.is_none());

    // attributesVocabulary contains the union of all record attributes.
    assert!(!synth.train.attributes_vocabulary.is_empty());
}

#[test]
fn synthesized_snapshots_pass_every_invariant() {
    let synth = synthesize_longevity(
        &seed_path(),
        SynthOptions {
            train_label: "longevity@2024-06",
            train_date: "2024-06-15",
            eval_label: "longevity@2024-12",
            eval_date: "2024-12-01",
            eval_companion_label: "longevity@2024-12",
            train_drop_fraction: 0.18,
            generated_at: "2024-12-01T00:00:00Z",
        },
    )
    .unwrap();

    let train_issues = check_all(&synth.train, &synth.idmap);
    assert!(
        train_issues.is_empty(),
        "train snapshot must pass every invariant, got: {train_issues:#?}"
    );

    let eval_issues = check_all(&synth.eval, &synth.idmap);
    assert!(
        eval_issues.is_empty(),
        "eval snapshot must pass every invariant, got: {eval_issues:#?}"
    );
}

#[test]
fn seed_orf_is_deterministic_and_in_range() {
    // Same symbol → same ORF, always.
    assert_eq!(seed_orf_for("SIRT1"), seed_orf_for("SIRT1"));
    assert_ne!(seed_orf_for("SIRT1"), seed_orf_for("SIRT3"));

    // ORF id falls in the hORF10000..hORF99999 range.
    for sym in ["SIRT1", "FOXO3", "MTOR", "TP53", "AKT1"] {
        let orf = seed_orf_for(sym);
        assert!(orf.starts_with("hORF"));
        let n: u32 = orf.trim_start_matches("hORF").parse().unwrap();
        assert!((10_000..=99_999).contains(&n), "{sym} -> {orf}");
    }
}

#[test]
fn idmap_roundtrip_holds_for_synthesized_data() {
    let synth = synthesize_longevity(
        &seed_path(),
        SynthOptions {
            train_label: "longevity@2024-06",
            train_date: "2024-06-15",
            eval_label: "longevity@2024-12",
            eval_date: "2024-12-01",
            eval_companion_label: "longevity@2024-12",
            train_drop_fraction: 0.18,
            generated_at: "2024-12-01T00:00:00Z",
        },
    )
    .unwrap();

    // by_orf[seed_orf_for(sym)] == sym for every protein
    for p in &synth.train.proteins {
        let orf = seed_orf_for(&p.symbol);
        assert_eq!(synth.idmap.by_orf.get(&orf), Some(&p.symbol));
    }

    // by_uniprot[u] == sym when uniprot present
    for p in &synth.train.proteins {
        if let Some(u) = &p.uniprot {
            assert_eq!(synth.idmap.by_uniprot.get(u), Some(&p.symbol));
        }
    }
}
