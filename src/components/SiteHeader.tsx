import { Link, useRouterState } from "@tanstack/react-router";

type NavLink = { to: string; label: string; emphasis?: boolean };

const nav: readonly NavLink[] = [
  { to: "/production", label: "Production", emphasis: true },
  { to: "/approach", label: "Approach" },
  { to: "/methods", label: "Methods" },
  { to: "/benchmarks", label: "Benchmarks" },
  { to: "/explorer", label: "Explorer" },
  { to: "/recipes", label: "Recipes" },
  { to: "/clinical", label: "Clinical" },
  { to: "/portal", label: "Portal" },
];

export function SiteHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="sticky top-0 z-50 bg-background/80 backdrop-blur-md border-b border-border px-6 md:px-8 py-4 flex justify-between items-center">
      <Link to="/" className="flex items-center gap-3 group">
        <div className="size-6 bg-accent rounded-sm" />
        <span className="font-bold tracking-tighter text-lg uppercase">
          Team Name <span className="font-normal text-muted-foreground">Pending</span>
        </span>
      </Link>
      <div className="hidden md:flex gap-6 text-xs font-medium uppercase tracking-widest text-muted-foreground items-center">
        {nav.map((n) => {
          const isActive = pathname === n.to;
          let className: string;
          if (n.emphasis) {
            className = isActive
              ? "px-2.5 py-1 rounded-full bg-foreground text-background border border-foreground transition-colors"
              : "px-2.5 py-1 rounded-full border border-foreground text-foreground hover:bg-foreground hover:text-background transition-colors";
          } else {
            className = isActive
              ? "text-foreground transition-colors"
              : "hover:text-accent transition-colors";
          }
          return (
            <Link key={n.to} to={n.to} className={className}>
              {n.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
