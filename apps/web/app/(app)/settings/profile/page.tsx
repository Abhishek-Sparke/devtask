"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  updateProfileSchema,
  type SessionUser,
  type UpdateProfileInput,
} from "@devtrack/shared";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/auth/field";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ProfileSettingsPage() {
  const { user, refresh } = useSession();
  const { setTheme } = useTheme();
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [theme, setThemeValue] = useState(user?.preferences.theme ?? "dark");
  const [emailNotifications, setEmailNotifications] = useState(user?.preferences.emailNotifications ?? true);
  const [digest, setDigest] = useState(user?.preferences.notificationDigest ?? "daily");

  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      name: user?.name ?? "",
      bio: user?.bio ?? "",
      location: user?.location ?? "",
      website: user?.website ?? "",
      company: user?.company ?? "",
      avatarUrl: user?.avatarUrl ?? "",
    },
  });

  useEffect(() => {
    if (!user) return;
    form.reset({
      name: user.name,
      bio: user.bio ?? "",
      location: user.location ?? "",
      website: user.website ?? "",
      company: user.company ?? "",
      avatarUrl: user.avatarUrl ?? "",
    });
    setThemeValue(user.preferences.theme);
    setEmailNotifications(user.preferences.emailNotifications);
    setDigest(user.preferences.notificationDigest);
    setTheme(user.preferences.theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function onSaveProfile(values: UpdateProfileInput) {
    try {
      // Empty strings clear a field, so send nulls for optional values.
      const payload = {
        name: values.name,
        bio: values.bio?.trim() ? values.bio : null,
        location: values.location?.trim() ? values.location : null,
        website: values.website?.trim() ? values.website : null,
        company: values.company?.trim() ? values.company : null,
        avatarUrl: values.avatarUrl?.trim() ? values.avatarUrl : null,
      };
      await api.patch<{ user: SessionUser }>("/api/users/me", payload);
      await refresh();
      toast.success("Profile saved");
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.fields) {
          for (const [field, message] of Object.entries(error.fields)) {
            form.setError(field as keyof UpdateProfileInput, { message });
          }
        }
        toast.error(error.message);
      } else {
        toast.error("Could not save the profile.");
      }
    }
  }

  async function onSavePreferences() {
    setPreferencesSaving(true);
    try {
      await api.patch<{ user: SessionUser }>("/api/users/me/preferences", {
        theme,
        emailNotifications,
        notificationDigest: digest,
      });
      setTheme(theme);
      await refresh();
      toast.success("Preferences saved");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not save preferences.");
    } finally {
      setPreferencesSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your profile and preferences.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Public profile</CardTitle>
          <CardDescription>This information is visible on your profile page.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(onSaveProfile)} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="name"
                label="Full name"
                error={form.formState.errors.name?.message}
                {...form.register("name")}
              />
              <div className="space-y-1.5">
                <Label>Username</Label>
                <Input value={user?.username ?? ""} disabled readOnly />
                <p className="text-xs text-muted-foreground">Usernames cannot change yet.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input value={user?.email ?? ""} disabled readOnly />
              </div>
              <Field
                id="company"
                label="Company"
                placeholder="Independent"
                error={form.formState.errors.company?.message}
                {...form.register("company")}
              />
              <Field
                id="location"
                label="Location"
                placeholder="Berlin, Germany"
                error={form.formState.errors.location?.message}
                {...form.register("location")}
              />
              <Field
                id="website"
                label="Website"
                placeholder="https://example.com"
                error={form.formState.errors.website?.message}
                {...form.register("website")}
              />
            </div>

            <Field
              id="avatarUrl"
              label="Avatar URL"
              placeholder="https://example.com/avatar.png"
              error={form.formState.errors.avatarUrl?.message}
              {...form.register("avatarUrl")}
            />

            <div className="space-y-1.5">
              <Label htmlFor="bio">Bio</Label>
              <Textarea
                id="bio"
                rows={3}
                maxLength={280}
                placeholder="A short description of your work."
                aria-invalid={Boolean(form.formState.errors.bio)}
                {...form.register("bio")}
              />
              {form.formState.errors.bio ? (
                <p className="text-xs text-destructive">{form.formState.errors.bio.message}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Up to 280 characters.</p>
              )}
            </div>

            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Save profile
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
          <CardDescription>Theme and notification settings stored with your account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="theme">Theme</Label>
              <select
                id="theme"
                value={theme}
                onChange={(event) => setThemeValue(event.target.value as typeof theme)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">System</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="digest">Email digest</Label>
              <select
                id="digest"
                value={digest}
                onChange={(event) => setDigest(event.target.value as typeof digest)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="off">Off</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
              <p className="text-xs text-muted-foreground">
                Email delivery is not connected yet; the choice is stored for later.
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={emailNotifications}
              onChange={(event) => setEmailNotifications(event.target.checked)}
              className="mt-0.5 size-4 rounded border-input accent-[hsl(var(--primary))]"
            />
            <span>
              Email me about assignments and reviews
              <span className="block text-xs text-muted-foreground">
                No email is sent in this deployment because no email provider is configured.
              </span>
            </span>
          </label>

          <Button type="button" onClick={() => void onSavePreferences()} disabled={preferencesSaving}>
            {preferencesSaving ? <Loader2 className="animate-spin" /> : null}
            Save preferences
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
