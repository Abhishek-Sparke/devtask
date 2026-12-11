import Link from "next/link";
import { GitBranch } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      className={cn("group inline-flex items-center gap-2.5 rounded-md font-semibold tracking-tight", className)}
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-inset ring-primary/30">
        <GitBranch className="size-4" strokeWidth={2.4} />
      </span>
      <span className="text-[15px]">DevTrack</span>
    </Link>
  );
}
