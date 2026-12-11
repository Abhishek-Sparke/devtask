import Link from "next/link";
import { Logo } from "@/components/logo";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface/40">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted-foreground">
            A focused workspace for source code, reviews and delivery plans. Built to run on free
            infrastructure.
          </p>
        </div>
        <div className="space-y-2 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Product</p>
          <Link href="/#features" className="block text-muted-foreground hover:text-foreground">Features</Link>
          <Link href="/#workflow" className="block text-muted-foreground hover:text-foreground">Workflow</Link>
          <Link href="/sign-up" className="block text-muted-foreground hover:text-foreground">Create account</Link>
        </div>
        <div className="space-y-2 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Account</p>
          <Link href="/sign-in" className="block text-muted-foreground hover:text-foreground">Sign in</Link>
          <Link href="/forgot-password" className="block text-muted-foreground hover:text-foreground">Reset password</Link>
          <Link href="/dashboard" className="block text-muted-foreground hover:text-foreground">Dashboard</Link>
        </div>
        <div className="space-y-2 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</p>
          <p className="text-muted-foreground">Phase 1: accounts, profiles, dashboard</p>
          <p className="text-xs text-muted-foreground">Free plan · no card required</p>
        </div>
      </div>
      <div className="border-t border-border/70 px-4 py-5 text-center text-xs text-muted-foreground sm:px-6">
        © {new Date().getFullYear()} DevTrack. An independent developer platform.
      </div>
    </footer>
  );
}
