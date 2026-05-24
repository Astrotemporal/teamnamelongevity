//! `ProofBundle` — the derived-doc audit trail emitted alongside each snapshot.
//!
//! For every aggregated `ProteinDataset` + `IdMap` we publish, we emit a
//! sibling JSON that enumerates:
//! - **inputs**: every source blob the pipeline read, with sha256 + (optional) URL.
//! - **generator**: the tool/version/git/rust pinning so the toolchain itself is recorded.
//! - **outputs**: every emitted JSON with sha256 + byte count.
//! - **invariants**: which gates ran + whether they all passed.
//!
//! Two scripts (`scripts/verify-snapshot.sh`, `scripts/reproduce-snapshot.sh`)
//! and a `ppi verify` subcommand consume this bundle to prove the published
//! bytes still match (no tampering / no non-determinism / no missing inputs).

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use ppi_schema::Domain;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const BUNDLE_SCHEMA: &str = "v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofBundle {
    pub bundle_schema: String,
    pub version: String,
    pub domain: Domain,
    pub snapshot_date: String,
    pub generated_at: String,
    pub generator: Generator,
    pub inputs: Vec<ProofInput>,
    pub outputs: Vec<ProofOutput>,
    pub invariants_passed: bool,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub invariant_failures: Vec<ProofInvariantIssue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Generator {
    pub tool: String,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_sha: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rust_version: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum InputKind {
    UpstreamDownload,
    SynthesisPort,
    LocalReference,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofInput {
    pub source: String,
    pub kind: InputKind,
    pub local_path: String,
    pub sha256: String,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub downloaded_at: Option<String>,
    /// Path (repo-relative) of the intermediate transform script, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extraction_script: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extraction_script_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofOutput {
    pub path: String,
    pub schema_name: String,
    pub sha256: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofInvariantIssue {
    pub kind: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum VerifyOutcome {
    Pass,
    Fail,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VerifyIssueKind {
    InputMissing,
    InputSha256Mismatch,
    InputByteCountMismatch,
    OutputMissing,
    OutputSha256Mismatch,
    OutputByteCountMismatch,
    ExtractionScriptMissing,
    ExtractionScriptSha256Mismatch,
    InvariantPublishTimeFailure,
}

#[derive(Debug, Clone)]
pub struct VerifyIssue {
    pub kind: VerifyIssueKind,
    pub path: String,
    pub detail: String,
}

#[derive(Debug)]
pub struct VerifyReport {
    pub outcome: VerifyOutcome,
    pub issues: Vec<VerifyIssue>,
    pub inputs_checked: usize,
    pub outputs_checked: usize,
}

/// Hash a file by streaming it; suitable for multi-GB sources.
pub fn sha256_file(path: impl AsRef<Path>) -> io::Result<(String, u64)> {
    let mut f = fs::File::open(&path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total: u64 = 0;
    loop {
        let n = io::Read::read(&mut f, &mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    Ok((hex::encode(hasher.finalize()), total))
}

/// Verify a proof bundle against the filesystem rooted at `repo_root`.
///
/// Pure read; no network. Returns `Pass` only if every input + output sha256
/// re-hashes to the bundled value AND the bundle was published with all
/// invariants green.
pub fn verify(bundle: &ProofBundle, repo_root: &Path) -> VerifyReport {
    let mut issues = Vec::new();

    if !bundle.invariants_passed {
        for issue in &bundle.invariant_failures {
            issues.push(VerifyIssue {
                kind: VerifyIssueKind::InvariantPublishTimeFailure,
                path: String::new(),
                detail: format!("{}: {}", issue.kind, issue.detail),
            });
        }
    }

    let mut inputs_checked = 0;
    for input in &bundle.inputs {
        inputs_checked += 1;
        verify_blob(
            &repo_root.join(&input.local_path),
            &input.sha256,
            input.bytes,
            VerifyIssueKind::InputMissing,
            VerifyIssueKind::InputSha256Mismatch,
            VerifyIssueKind::InputByteCountMismatch,
            &input.local_path,
            &mut issues,
        );
        if let (Some(script), Some(expected_sha)) =
            (&input.extraction_script, &input.extraction_script_sha256)
        {
            verify_blob(
                &repo_root.join(script),
                expected_sha,
                0,
                VerifyIssueKind::ExtractionScriptMissing,
                VerifyIssueKind::ExtractionScriptSha256Mismatch,
                VerifyIssueKind::ExtractionScriptSha256Mismatch,
                script,
                &mut issues,
            );
        }
    }

    let mut outputs_checked = 0;
    for output in &bundle.outputs {
        outputs_checked += 1;
        verify_blob(
            &repo_root.join(&output.path),
            &output.sha256,
            output.bytes,
            VerifyIssueKind::OutputMissing,
            VerifyIssueKind::OutputSha256Mismatch,
            VerifyIssueKind::OutputByteCountMismatch,
            &output.path,
            &mut issues,
        );
    }

    VerifyReport {
        outcome: if issues.is_empty() {
            VerifyOutcome::Pass
        } else {
            VerifyOutcome::Fail
        },
        issues,
        inputs_checked,
        outputs_checked,
    }
}

#[allow(clippy::too_many_arguments)]
fn verify_blob(
    full_path: &PathBuf,
    expected_sha: &str,
    expected_bytes: u64,
    miss_kind: VerifyIssueKind,
    sha_kind: VerifyIssueKind,
    bytes_kind: VerifyIssueKind,
    label: &str,
    out: &mut Vec<VerifyIssue>,
) {
    let (got_sha, got_bytes) = match sha256_file(full_path) {
        Ok(v) => v,
        Err(_) => {
            out.push(VerifyIssue {
                kind: miss_kind,
                path: label.to_string(),
                detail: format!("file not found at {}", full_path.display()),
            });
            return;
        }
    };
    if got_sha != expected_sha {
        out.push(VerifyIssue {
            kind: sha_kind,
            path: label.to_string(),
            detail: format!("expected {expected_sha}, got {got_sha}"),
        });
    }
    // expected_bytes == 0 means "don't check" (used for extraction scripts whose
    // size isn't recorded — only the hash matters).
    if expected_bytes != 0 && got_bytes != expected_bytes {
        out.push(VerifyIssue {
            kind: bytes_kind,
            path: label.to_string(),
            detail: format!("expected {expected_bytes} bytes, got {got_bytes}"),
        });
    }
}

/// Builder for assembling a ProofBundle while the pipeline runs.
#[derive(Debug, Default)]
pub struct ProofBundleBuilder {
    pub inputs: Vec<ProofInput>,
    pub outputs: Vec<ProofOutput>,
    pub gen_extras: BTreeMap<String, String>,
}

impl ProofBundleBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record_input(&mut self, input: ProofInput) -> &mut Self {
        self.inputs.push(input);
        self
    }

    pub fn record_output(&mut self, output: ProofOutput) -> &mut Self {
        self.outputs.push(output);
        self
    }

    pub fn finalize(
        self,
        version: String,
        domain: Domain,
        snapshot_date: String,
        generated_at: String,
        generator: Generator,
        invariants_passed: bool,
        invariant_failures: Vec<ProofInvariantIssue>,
    ) -> ProofBundle {
        ProofBundle {
            bundle_schema: BUNDLE_SCHEMA.to_string(),
            version,
            domain,
            snapshot_date,
            generated_at,
            generator,
            inputs: self.inputs,
            outputs: self.outputs,
            invariants_passed,
            invariant_failures,
        }
    }
}
