"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@devtrack/shared";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/auth/field";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [devToken, setDevToken] = useState<string | null>(null);

  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  async function onSubmit(values: ForgotPasswordInput) {
    try {
      const data = await api.post<{ success: true; resetToken?: string }>(
        "/api/auth/forgot-password",
        values
      );
      setSent(true);
      setDevToken(data.resetToken ?? null);
      toast.success("Request received");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "The request failed.");
    }
  }

  return (
    <Card className="animate-fade-in">
      <CardHeader>
        <CardTitle className="text-xl">Reset your password</CardTitle>
        <CardDescription>
          Enter your account email. If the account exists, a reset link is created.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sent ? (
          <div className="space-y-4 text-sm">
            <p className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
              Request received. Check the instructions below.
            </p>
            <p className="text-muted-foreground">
              DevTrack does not send email in this deployment. A reset link is written to the API
              log instead.
            </p>
            {devToken ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Development reset link:</p>
                <Link
                  href={`/reset-password?token=${devToken}`}
                  className="block break-all rounded-md border border-border bg-surface p-3 font-mono text-xs text-primary hover:underline"
                >
                  /reset-password?token={devToken}
                </Link>
              </div>
            ) : null}
            <Button asChild variant="secondary" className="w-full">
              <Link href="/sign-in">Back to sign in</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Field
              id="email"
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              error={form.formState.errors.email?.message}
              {...form.register("email")}
            />
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Send reset link
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              <Link href="/sign-in" className="text-primary hover:underline">
                Back to sign in
              </Link>
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
