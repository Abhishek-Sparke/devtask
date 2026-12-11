"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  Blocks,
  Building2,
  CircleDot,
  GitPullRequest,
  LayoutDashboard,
  Search,
  Settings,
  User,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useSession } from "@/components/session-provider";
import { cn } from "@/lib/utils";

interface CommandItem {
  label: string;
  hint: string;
  href?: string;
  icon: React.ElementType;
  available: boolean;
}

export function CommandPalette() {
  const router = useRouter();
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo<CommandItem[]>(
    () => [
      { label: "Dashboard", hint: "Overview", href: "/dashboard", icon: LayoutDashboard, available: true },
      {
        label: "My profile",
        hint: user ? `@${user.username}` : "Your public page",
        href: user ? `/u/${user.username}` : "/sign-in",
        icon: User,
        available: Boolean(user),
      },
      { label: "Profile settings", hint: "Account", href: "/settings/profile", icon: Settings, available: true },
      { label: "Repositories", hint: "Code and history", href: "/repositories", icon: Blocks, available: true },
      { label: "Issues", hint: "Assigned and created", href: "/issues", icon: CircleDot, available: true },
      { label: "Pull requests", hint: "Diffs and review", href: "/pull-requests", icon: GitPullRequest, available: true },
      { label: "Organizations", hint: "Teams and roles", href: "/organizations", icon: Building2, available: true },
      { label: "Notifications", hint: "Reviews and assignments", href: "/notifications", icon: Bell, available: true },
    ],
    [user]
  );

  const needle = query.trim();
  const searchEntry: CommandItem = {
    label: needle ? `Search for “${needle}”` : "Search everything",
    hint: "Repositories, issues, people",
    href: needle.length >= 2 ? `/search?q=${encodeURIComponent(needle)}` : "/search",
    icon: Search,
    available: true,
  };

  const filtered = [
    searchEntry,
    ...commands.filter((command) =>
      `${command.label} ${command.hint}`.toLowerCase().includes(needle.toLowerCase())
    ),
  ];

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  function run(command: CommandItem) {
    if (!command.available || !command.href) return;
    setOpen(false);
    setQuery("");
    router.push(command.href);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = filtered[activeIndex];
      if (command) run(command);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-8 w-full max-w-xs items-center gap-2 rounded-md border border-border bg-surface/60 px-3 text-left text-xs text-muted-foreground hover:border-input sm:flex"
        aria-label="Open command palette"
      >
        <Search className="size-3.5" />
        <span>Search DevTrack</span>
        <kbd className="ml-auto rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground sm:hidden"
        aria-label="Search"
      >
        <Search className="size-4" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[12%] p-0">
          <DialogTitle className="sr-only">Command palette</DialogTitle>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Search pages and settings…"
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              esc
            </kbd>
          </div>
          <ul className="max-h-72 overflow-y-auto p-2" role="listbox" aria-label="Commands">
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">No matches.</li>
            ) : (
              filtered.map((command, index) => (
                <li key={command.label}>
                  <button
                    type="button"
                    onClick={() => run(command)}
                    onMouseEnter={() => setActiveIndex(index)}
                    disabled={!command.available}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm",
                      index === activeIndex && command.available ? "bg-accent" : "",
                      command.available ? "text-foreground" : "cursor-not-allowed text-muted-foreground/60"
                    )}
                  >
                    <command.icon className="size-4 text-muted-foreground" />
                    <span>{command.label}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">
                      {command.available ? command.hint : `Not yet · ${command.hint}`}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
