export function SiteFooter() {
  return (
    <footer className="border-t border-border mt-32 px-6 md:px-8 py-12">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row gap-6 justify-between items-start md:items-center">
        <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-[0.2em]">
          Team Name Pending © {new Date().getFullYear()} — For research purposes only
        </div>
        <div className="flex gap-6 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          <a href="/approach" className="hover:text-foreground">Methods</a>
          <a href="/clinical" className="hover:text-foreground">Ethics</a>
          <a href="mailto:research@team-name-pending.lab" className="hover:text-foreground">Contact</a>
        </div>
      </div>
    </footer>
  );
}
