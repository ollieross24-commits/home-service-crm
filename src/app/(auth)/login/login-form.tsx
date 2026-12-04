"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";

export function LoginForm({ next, resetDone, deleted }: { next?: string; resetDone?: boolean; deleted?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setLoading(true);
    setError(null);
    const { error } = await authClient.signIn.email({
      email: String(fd.get("email")),
      password: String(fd.get("password")),
      rememberMe: fd.get("remember") === "on",
    });
    setLoading(false);
    if (error) {
      setError(error.status === 429 ? "Too many attempts. Wait a minute and try again." : error.message ?? "Email or password is incorrect.");
      return;
    }
    router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <h1 className="text-[18px] font-semibold">Sign in</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">Welcome back.</p>
      </div>
      {resetDone && <Alert tone="success">Your password was changed. Sign in with the new one.</Alert>}
      {deleted && <Alert tone="success">Your account was deleted.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required autoFocus />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <div className="flex items-center justify-between text-[13px]">
        <label className="flex items-center gap-2 text-muted-foreground">
          <input type="checkbox" name="remember" defaultChecked className="size-4 accent-[var(--primary)]" /> Keep me signed in
        </label>
        <Link href="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" className="w-full" size="lg" loading={loading}>
        Sign in
      </Button>
      <p className="text-center text-[13px] text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
