/**
 * Tiny per-row sparkline showing which offline-trained scorers agree on a
 * (target, candidate) pair. Reads from src/data/predictions.<domain>.<version>.json.
 *
 * Three cells in order: GNRE · GFlowNet · Ensemble (NN gating). Colour
 * intensity scales with the score value [0, 1]. Dim cells indicate "no
 * prediction" — happens when the model hasn't been trained for this version,
 * or the (target, candidate) pair wasn't in scoring scope.
 */
import { scoreFromPredictions, predictionsHaveScorer } from "@/data/predictions";
import type { Metric } from "@/data/proteins.schema";
import { cn } from "@/lib/utils";

const SCORERS: { id: Metric; label: string }[] = [
  { id: "rlm", label: "GNRE" },
  { id: "gflownet", label: "GFlowNet" },
  { id: "ensemble", label: "Ensemble" },
];

function bucket(value: number | undefined): string {
  if (value === undefined) return "bg-muted/20";
  if (value >= 0.8) return "bg-accent";
  if (value >= 0.6) return "bg-accent/70";
  if (value >= 0.4) return "bg-accent/50";
  if (value >= 0.2) return "bg-accent/30";
  if (value > 0) return "bg-accent/15";
  return "bg-muted/30";
}

export function ProvenanceSparkline({
  version,
  target,
  candidate,
}: {
  version: string;
  target: string;
  candidate: string;
}) {
  const cells = SCORERS.map((s) => ({
    ...s,
    score: predictionsHaveScorer(version, s.id)
      ? scoreFromPredictions(version, s.id, target, candidate)
      : undefined,
  }));

  return (
    <div
      className="inline-flex items-center gap-1"
      title={cells.map((c) => `${c.label}: ${c.score?.toFixed(3) ?? "—"}`).join(" · ")}
    >
      {cells.map((c) => (
        <div key={c.id} className="flex flex-col items-center gap-0.5">
          <span
            className={cn("inline-block h-3 w-3 rounded-sm border border-border", bucket(c.score))}
            aria-label={`${c.label}: ${c.score?.toFixed(3) ?? "no data"}`}
          />
          <span className="text-[8px] font-mono uppercase tracking-tight text-muted-foreground/70 leading-none">
            {c.id === "rlm" ? "N" : c.id === "gflownet" ? "G" : "E"}
          </span>
        </div>
      ))}
    </div>
  );
}
