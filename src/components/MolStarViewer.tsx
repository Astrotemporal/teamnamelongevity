import { useState } from "react";
import { Maximize2, X } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { SigmaGraph, useLayout } from "@/components/SigmaGraph";
import { UNIPROT_BY_SYMBOL } from "@/data/uniprot";
import type { Subnetwork } from "@/data/networks";

interface Props {
  uniprot: string;
  label: string;
  /** Optional one-line caption shown below the viewer */
  caption?: string;
  height?: number;
  /** When provided, enables the expand-to-panel topology + hover-preview view */
  network?: Subnetwork;
}

/**
 * Embeds Mol* viewer pointed at the AlphaFold predicted structure for the
 * given UniProt accession. Optionally exposes an "expand" affordance that
 * opens a larger panel with the protein topology on one side and a
 * Mol* preview that swaps as you hover nodes on the other.
 */
export function MolStarViewer({
  uniprot,
  label,
  caption,
  height = 520,
  network,
}: Props) {
  const [loaded, setLoaded] = useState(false);
  const src = molstarUrl(uniprot);

  return (
    <div className="bg-background rounded-xl border border-border overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            AlphaFold · pLDDT-colored
          </div>
          <div className="font-mono text-sm truncate">
            {label} <span className="text-muted-foreground">· {uniprot}</span>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {network && (
            <ExpandedView focal={label} focalUniprot={uniprot} network={network} />
          )}
          <a
            href={`https://alphafold.ebi.ac.uk/entry/${uniprot}`}
            target="_blank"
            rel="noreferrer"
            className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors"
          >
            AFDB ↗
          </a>
        </div>
      </div>
      <div className="relative w-full bg-secondary" style={{ height }}>
        {!loaded && (
          <div className="absolute inset-0 grid place-items-center text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Loading structure…
          </div>
        )}
        <iframe
          src={src}
          title={`Structure of ${label}`}
          className="absolute inset-0 w-full h-full"
          onLoad={() => setLoaded(true)}
          loading="lazy"
        />
      </div>
      {caption && (
        <div className="px-4 py-2 border-t border-border text-[11px] text-muted-foreground">
          {caption}
        </div>
      )}
    </div>
  );
}

function molstarUrl(uniprot: string) {
  return `https://molstar.org/viewer/?afdb=${uniprot}&hide-controls=1`;
}

/** Expanded panel: topology graph + Mol* preview synced to hovered node. */
function ExpandedView({
  network,
  focal,
  focalUniprot,
}: {
  network: Subnetwork;
  focal: string;
  focalUniprot: string;
}) {
  const positions = useLayout(network);
  const [hovered, setHovered] = useState<string | null>(null);

  // Resolve the protein currently driving the Mol* preview.
  const activeSymbol = hovered ?? focal;
  const activeUniprot =
    (hovered ? UNIPROT_BY_SYMBOL[hovered] : focalUniprot) ?? focalUniprot;
  const hasStructure = Boolean(
    hovered ? UNIPROT_BY_SYMBOL[hovered] : focalUniprot,
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5"
          aria-label="Expand structure + topology panel"
        >
          <Maximize2 className="size-3" />
          Expand
        </button>
      </DialogTrigger>
      <DialogContent
        className="max-w-[min(1400px,96vw)] w-[96vw] h-[90vh] p-0 gap-0 overflow-hidden flex flex-col"
        // hide default close to render our own (default sits over the iframe)
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              {network.title}
            </div>
            <div className="text-sm font-mono truncate">
              Topology + AlphaFold · hover any node to preview its structure
            </div>
          </div>
          <DialogPrimitive.Close asChild>
            <button
              type="button"
              className="rounded-sm p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
          </DialogPrimitive.Close>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-5 flex-1 min-h-0">
          <div className="lg:col-span-3 relative bg-secondary/30 border-r border-border min-h-[300px]">
            {positions ? (
              <SigmaGraph
                network={network}
                method="l3"
                positions={positions}
                hoveredNode={hovered}
                onHoverNode={setHovered}
                threshold={0.5}
              />
            ) : (
              <div className="absolute inset-0 grid place-items-center text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                Computing layout…
              </div>
            )}
            <div className="absolute bottom-3 left-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground bg-background/80 backdrop-blur px-2 py-1 rounded">
              L3 topology · threshold ≥ 0.50
            </div>
          </div>
          <div className="lg:col-span-2 flex flex-col min-h-[300px]">
            <div className="px-4 py-3 border-b border-border">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {hovered ? "Hovered protein" : "Focal protein"}
              </div>
              <div className="font-mono text-sm truncate">
                {activeSymbol}{" "}
                <span className="text-muted-foreground">· {activeUniprot}</span>
              </div>
            </div>
            <div className="relative flex-1 bg-secondary">
              {hasStructure ? (
                <iframe
                  key={activeUniprot}
                  src={molstarUrl(activeUniprot)}
                  title={`Structure of ${activeSymbol}`}
                  className="absolute inset-0 w-full h-full"
                />
              ) : (
                <div className="absolute inset-0 grid place-items-center text-center px-6">
                  <div className="text-[11px] font-mono text-muted-foreground max-w-xs">
                    No AlphaFold preview wired for{" "}
                    <span className="text-foreground">{activeSymbol}</span> yet —
                    add its UniProt accession to <span className="text-foreground">src/data/uniprot.ts</span>.
                  </div>
                </div>
              )}
            </div>
            <div className="px-4 py-2 border-t border-border text-[11px] text-muted-foreground">
              Tip: hover a graph node to swap the structure preview.
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
