"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { registerSchema, type RegisterInput, type SessionUser } from "@devtrack/shared";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/auth/field";

export default function SignUpPage() {
  const router = useRouter();
  const { user, loading, refresh } = useSession();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", username: "", email: "", password: "" },
  });

  useEffect(() => {
    if (!loading && user) router.replace("/dashboard");
  }, [loading, user, router]);

  async function onSubmit(values: RegisterInput) {
    setFormError(null);
    try {
      await api.post<{ user: SessionUser }>("/api/auth/register", values);
      await refresh();
      toast.success("Account created");
      router.push("/dashboard");
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.fields) {
          for (const [field, message] of Object.entries(error.fields)) {
            form.setError(field as keyof RegisterInput, { message });
          }
        }
        setFormError(error.message);
        toast.error(error.message);
      } else {
        setFormError("The request failed.");
      }
    }
  }

  return (
    <Card className="animate-fade-in">
      <CardHeader>
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>Your username becomes your public profile address.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Field
            id="name"
            label="Full name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            error={form.formState.errors.name?.message}
            {...form.register("name")}
          />
          <Field
            id="username"
            label="Username"
            autoComplete="username"
            placeholder="ada"
            error={form.formState.errors.username?.message}
            hint="Letters, numbers and single hyphens."
            {...form.register("username")}
          />
          <Field
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            error={form.formState.errors.email?.message}
            {...form.register("email")}
          />
          <Field
            id="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 10 characters"
            error={form.formState.errors.password?.message}
            hint="Use at least 10 characters, with a letter and a number."
            {...form.register("password")}
          />

          {formError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {formError}
            </p>
          ) : null}

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : null}
            Create account
          </Button>
        </form>

        <p className="mt-4 text-xs text-muted-foreground">
          Email verification needs an email provider. This deployment does not send email yet, so
          accounts are marked unverified.
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          Already have an account?{" "}
          <Link href="/sign-in" className="text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
