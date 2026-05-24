/**
 * Small horizontal banner shown at the top of every "experimental + next
 * steps" page (/approach, /methods, /benchmarks, /explorer, /recipes,
 * /clinical, /portal). Points to the canonical production-model write-up at
 * /production so visitors who land deep in the site still find the headline
 * model and benchmark.
 */
import { Link } from "@tanstack/react-router";

export function ProductionBadge() {
  return (
    <div className="mb-6 inline-flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.18em] text-muted-foreground border border-border rounded-full px-3 py-1.5 bg-secondary/30">
      <span className="size-1.5 rounded-full bg-accent" />
      <span>Experimental + next-steps</span>
      <span className="text-muted-foreground/40">·</span>
      <Link
        to="/production"
        className="text-foreground hover:text-accent transition-colors normal-case tracking-normal font-sans"
      >
        See the production model →
      </Link>
    </div>
  );
}
