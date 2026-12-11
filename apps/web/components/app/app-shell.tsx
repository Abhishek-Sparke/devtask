"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bell,
  Blocks,
  Building2,
  CircleDot,
  GitPullRequest,
  LayoutDashboard,
  Menu,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { CommandPalette } from "@/components/app/command-palette";
import { UserMenu } from "@/components/app/user-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const primaryNav: Array<{
  href: string;
  label: string;
  icon: LucideIcon;
  available: boolean;
  phase?: string;
}> = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, available: true },
  { href: "/repositories", label: "Repositories", icon: Blocks, available: true },
  { href: "/issues", label: "Issues", icon: CircleDot, available: true },
  { href: "/pull-requests", label: "Pull requests", icon: GitPullRequest, available: true },
  { href: "/organizations", label: "Organizations", icon: Building2, available: true },
  { href: "/search", label: "Search", icon: Search, available: true },
  { href: "/notifications", label: "Notifications", icon: Bell, available: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const nav = (
    <nav className="space-y-1" aria-label="Main">
      {primaryNav.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        if (!item.available) {
          return (
            <span
              key={item.href}
              aria-disabled="true"
              className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground/60"
            >
              <item.icon className="size-4" />
              <span>{item.label}</span>
              <span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-wide">
                {item.phase}
              </span>
            </span>
          );
        }
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
              active
                ? "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/20"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <item.icon className={cn("size-4", active && "text-primary")} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface/40 px-3 py-4 lg:flex">
        <div className="px-1.5">
          <Logo href="/dashboard" />
        </div>
        <div className="mt-6 flex-1">{nav}</div>
        <div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Phase 5</p>
          <p className="mt-1">Search, repository insights and board drag-and-drop now use real data.</p>
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/60"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-64 border-r border-border bg-surface px-3 py-4">
            <div className="flex items-center justify-between px-1.5">
              <Logo href="/dashboard" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-accent"
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-6">{nav}</div>
          </div>
        </div>
      ) : null}

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-4" />
          </button>
          <div className="flex flex-1 items-center">
            <CommandPalette />
          </div>
          <ThemeToggle />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
