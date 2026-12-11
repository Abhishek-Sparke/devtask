import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Blocks,
  CheckCircle2,
  Code2,
  GitPullRequest,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  MessageSquare,
  ShieldCheck,
  Terminal,
  Users,
  Webhook,
} from "lucide-react";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { ProductPreview } from "@/components/marketing/product-preview";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const features = [
  {
    icon: Layers,
    title: "Repositories",
    description: "Create or import repositories. Browse folders, files and README content.",
    phase: "Phase 2",
  },
  {
    icon: Code2,
    title: "Code browser",
    description: "Read source with syntax highlighting, breadcrumbs and file metadata.",
    phase: "Phase 2",
  },
  {
    icon: GitPullRequest,
    title: "Pull requests",
    description: "Compare branches, review diffs and merge after the provider confirms.",
    phase: "Available",
  },
  {
    icon: MessageSquare,
    title: "Code review",
    description: "Approve, request changes or leave inline comments on a change.",
    phase: "Available",
  },
  {
    icon: ListChecks,
    title: "Issue tracking",
    description: "Track bugs and requests with labels, priorities and milestones.",
    phase: "Available",
  },
  {
    icon: Blocks,
    title: "Project boards",
    description: "Move tasks from backlog to done on a kanban board with drag and drop.",
    phase: "Phase 4",
  },
  {
    icon: Users,
    title: "Teams and roles",
    description: "Organizations, teams and five roles, enforced on the server.",
    phase: "Phase 4",
  },
  {
    icon: Bell,
    title: "Notifications",
    description: "Assignments, reviews and comments with read state and preferences.",
    phase: "Available",
  },
];

const securityPoints = [
  { icon: KeyRound, text: "Passwords hashed with PBKDF2-SHA256 and a unique salt per user." },
  { icon: Lock, text: "Session tokens stored as hashes in HTTP-only, SameSite cookies." },
  { icon: ShieldCheck, text: "Server-side role checks on every protected route." },
  { icon: Webhook, text: "Webhook signatures verified before any GitHub event is applied." },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border">
          <div className="pointer-events-none absolute inset-0 surface-grid opacity-40" aria-hidden />
          <div className="relative mx-auto w-full max-w-6xl px-4 pb-14 pt-16 sm:px-6 sm:pt-24">
            <div className="mx-auto max-w-3xl text-center">
              <Badge variant="primary" className="mx-auto">
                <Terminal className="size-3" /> Phase 1 is live: accounts, profiles, dashboard
              </Badge>
              <h1 className="mt-5 text-balance text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl md:text-6xl">
                Code, review and ship
                <span className="text-primary"> in one workspace</span>
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-pretty text-base text-muted-foreground sm:text-lg">
                DevTrack keeps source code, reviews, issues and delivery plans together. No tabs,
                no copy and paste, no paid plan to start.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button asChild size="lg" className="w-full sm:w-auto">
                  <Link href="/sign-up">
                    Get started <ArrowRight />
                  </Link>
                </Button>
                <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
                  <Link href="#features">Explore features</Link>
                </Button>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Free plan · no credit card · email and password sign up
              </p>
            </div>

            <div className="mx-auto mt-12 max-w-4xl">
              <ProductPreview />
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Interface preview. Some views arrive in later phases; the phase list below is exact.
              </p>
            </div>
          </div>
        </section>

        {/* Introduction */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Built for small teams that read code together
              </h2>
              <p className="mt-3 text-sm text-muted-foreground">
                DevTrack is an independent developer platform. It combines the parts a team needs
                each day: repositories, review, issue tracking and planning.
              </p>
            </div>
            <div className="mt-8 grid gap-3 md:grid-cols-3">
            {[
              {
                title: "One source of truth",
                body: "Repository metadata, pull requests and issues live in one relational database, so links stay correct.",
              },
              {
                title: "Free by design",
                body: "Cloudflare Workers, D1, R2 and Pages free tiers. No card, no always-on server, no surprise bill.",
              },
              {
                title: "Honest interface",
                body: "Empty states and phase labels replace invented numbers. A merge is shown only after the provider confirms it.",
              },
            ].map((item) => (
              <div key={item.title} className="rounded-lg border border-border bg-surface/40 p-5">
                <CheckCircle2 className="size-5 text-success" />
                <h3 className="mt-3 text-sm font-semibold">{item.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{item.body}</p>
              </div>
            ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="border-b border-border scroll-mt-16">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Features</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">Everything in the loop</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Each card shows the phase that delivers it. DevTrack ships one phase at a time and
                stays runnable after each one.
              </p>
            </div>
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((feature) => (
                <div
                  key={feature.title}
                  className="group rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/40"
                >
                  <div className="flex items-center justify-between">
                    <feature.icon className="size-5 text-primary" />
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                      {feature.phase}
                    </span>
                  </div>
                  <h3 className="mt-4 text-sm font-semibold">{feature.title}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Repository management */}
        <section className="border-b border-border">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-16 sm:px-6 md:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Repositories</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">Understand a project in minutes</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Import a GitHub repository or start a native one. Read the README, move through
                folders and check the last commit on any file without cloning.
              </p>
              <ul className="mt-6 space-y-3 text-sm">
                {[
                  "Folder and file navigation with breadcrumbs",
                  "Syntax highlighting for common languages",
                  "Commit history with diff statistics",
                  "Branch list with the default branch marked",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2 text-muted-foreground">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-border bg-surface/50 p-4">
              <div className="rounded-lg border border-border bg-background p-4 font-mono text-[12px] leading-relaxed">
                <p className="text-muted-foreground">// src/lib/session.ts</p>
                <p>
                  <span className="text-primary">export async function</span> createSession(db, userId) {"{"}
                </p>
                <p className="pl-4">const token = randomToken();</p>
                <p className="pl-4">await db.insert(sessions).values({"{"}</p>
                <p className="pl-8">userId, tokenHash: await sha256(token),</p>
                <p className="pl-4">{"});"}</p>
                <p className="pl-4 text-muted-foreground">// cookie is httpOnly and SameSite=Lax</p>
                <p>{"}"}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Collaboration + team workflow */}
        <section id="workflow" className="border-b border-border scroll-mt-16">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-border bg-card p-6 md:col-span-2">
                <MessageSquare className="size-5 text-primary" />
                <h3 className="mt-4 text-lg font-semibold">Review where the change is</h3>
                <p className="mt-2 max-w-xl text-sm text-muted-foreground">
                  Comments sit next to the lines they discuss. Reviews collect approvals and change
                  requests, and the pull request shows who still needs to look.
                </p>
                <div className="mt-6 space-y-2">
                  {[
                    { who: "PM", text: "Can we cap this at 10 attempts per window?", tone: "border-warning/40" },
                    { who: "DV", text: "Yes. The bucket key now includes the email address.", tone: "border-success/40" },
                  ].map((comment) => (
                    <div key={comment.who} className={`rounded-lg border ${comment.tone} bg-surface/40 p-3`}>
                      <div className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary/20 text-[10px] font-semibold text-primary">
                          {comment.who}
                        </span>
                        <span className="text-xs text-muted-foreground">review comment</span>
                      </div>
                      <p className="mt-1.5 text-sm">{comment.text}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-6">
                <Blocks className="size-5 text-primary" />
                <h3 className="mt-4 text-lg font-semibold">Plan the next sprint</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Tasks move across backlog, to do, in progress, review and done.
                </p>
                <div className="mt-5 space-y-2 text-xs">
                  {[
                    { label: "Backlog", count: "3", color: "bg-muted-foreground/40" },
                    { label: "In progress", count: "2", color: "bg-primary" },
                    { label: "Review", count: "1", color: "bg-warning" },
                    { label: "Done", count: "8", color: "bg-success" },
                  ].map((column) => (
                    <div key={column.label} className="flex items-center gap-2 rounded-md border border-border bg-surface/40 px-2.5 py-2">
                      <span className={`size-1.5 rounded-full ${column.color}`} />
                      <span className="text-muted-foreground">{column.label}</span>
                      <span className="ml-auto font-mono text-[10px] text-muted-foreground">{column.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="border-b border-border scroll-mt-16">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-[1fr_1.2fr]">
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-primary">Security</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">Private work stays private</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Access checks run on the server. A private repository never reaches a user who is
                not a member, even if someone guesses the URL.
              </p>
              <Button asChild variant="secondary" className="mt-6">
                <Link href="/sign-up">
                  Create an account <ArrowRight />
                </Link>
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {securityPoints.map((point) => (
                <div key={point.text} className="rounded-lg border border-border bg-card p-5">
                  <point.icon className="size-5 text-success" />
                  <p className="mt-3 text-sm text-muted-foreground">{point.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <div className="rounded-xl border border-primary/30 bg-primary/5 px-6 py-12 text-center">
              <h2 className="text-balance text-3xl font-semibold tracking-tight">
                Start with your account and profile
              </h2>
              <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground">
                Phase 1 gives you secure sign up, sign in, a profile page and a dashboard that
                shows real account data.
              </p>
              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button asChild size="lg">
                  <Link href="/sign-up">Create free account</Link>
                </Button>
                <Button asChild variant="outline" size="lg">
                  <Link href="/sign-in">Sign in</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
