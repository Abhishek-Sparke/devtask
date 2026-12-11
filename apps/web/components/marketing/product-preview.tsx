import { GitBranch, FolderIcon, FileCode2, GitPullRequest, CircleDot, CheckCircle2 } from "lucide-react";

/**
 * A static illustration of the DevTrack interface. It shows layout and
 * styling only. It is not connected to real data.
 */
export function ProductPreview() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/20">
      <div className="flex items-center gap-2 border-b border-border bg-surface/60 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-destructive/70" />
        <span className="size-2.5 rounded-full bg-warning/70" />
        <span className="size-2.5 rounded-full bg-success/70" />
        <span className="ml-3 font-mono text-[11px] text-muted-foreground">devtrack.app/rocket</span>
      </div>

      <div className="grid gap-0 md:grid-cols-[1fr_260px]">
        <div className="border-b border-border p-4 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm">
              <FolderIcon className="size-4 text-primary" />
              <span className="font-medium">rocket</span>
              <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                Private
              </span>
            </div>
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 font-mono text-[11px] text-muted-foreground">
              <GitBranch className="size-3" /> main
            </div>
          </div>

          <div className="mt-4 space-y-1 text-[13px]">
            {[
              { name: "apps", type: "dir", msg: "add worker api", time: "2h" },
              { name: "packages", type: "dir", msg: "share validation", time: "5h" },
              { name: "README.md", type: "file", msg: "setup steps", time: "1d" },
              { name: "package.json", type: "file", msg: "free tier deps", time: "2d" },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground odd:bg-surface/40"
              >
                {item.type === "dir" ? (
                  <FolderIcon className="size-3.5 text-primary/80" />
                ) : (
                  <FileCode2 className="size-3.5" />
                )}
                <span className="text-foreground/90">{item.name}</span>
                <span className="ml-auto hidden truncate text-[11px] sm:block">{item.msg}</span>
                <span className="w-8 text-right text-[11px]">{item.time}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 p-4 text-[12px]">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Open pull requests</p>
          {[
            { title: "Rate limit auth routes", id: "#18", ok: true },
            { title: "Session cookie cleanup", id: "#17", ok: false },
          ].map((pr) => (
            <div key={pr.id} className="rounded-md border border-border bg-surface/50 p-2.5">
              <div className="flex items-start gap-2">
                <GitPullRequest className="mt-0.5 size-3.5 text-success" />
                <div>
                  <p className="leading-snug text-foreground/90">{pr.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{pr.id}</p>
                </div>
              </div>
              {pr.ok ? (
                <p className="mt-2 flex items-center gap-1 text-[10px] text-success">
                  <CheckCircle2 className="size-3" /> 1 approval
                </p>
              ) : (
                <p className="mt-2 flex items-center gap-1 text-[10px] text-warning">
                  <CircleDot className="size-3" /> review needed
                </p>
              )}
            </div>
          ))}
          <div className="rounded-md border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
            Board: 6 tasks in progress
          </div>
        </div>
      </div>
    </div>
  );
}
