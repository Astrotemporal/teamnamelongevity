/**
 * Tiny smoke tests for identifier detection. Run with `bunx vitest run`
 * once vitest is added — kept as pure functions so they can also be
 * exercised from a Node script.
 */
import { detectIdKind } from "../identifier";

const cases: Array<[string, ReturnType<typeof detectIdKind>]> = [
  ["SIRT1", "symbol"],
  ["FOXO3", "symbol"],
  ["hORF12345", "orf"],
  ["ORF999", "orf"],
  ["5934", "orf"],
  ["Q96EB6", "uniprot"],
  ["P04637", "uniprot"],
  ["ENSG00000142208", "ensembl-gene"],
  ["ENSP00000312345.1", "ensembl-protein"],
  ["", "unknown"],
];

export function runIdentifierTests() {
  const failures: string[] = [];
  for (const [input, expected] of cases) {
    const got = detectIdKind(input);
    if (got !== expected) failures.push(`detectIdKind("${input}") = ${got}, want ${expected}`);
  }
  return failures;
}
