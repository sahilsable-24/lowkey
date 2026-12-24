"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { api, tryAgain } from "@/lib/api";

type Errors = { identifier?: string; password?: string; form?: string };

export function LoginForm() {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);

  function fail(next: Errors, focus?: "identifier" | "password") {
    setPending(false);
    setErrors(next);
    const box = focus && form.current?.elements.namedItem(focus);
    if (box instanceof HTMLInputElement) box.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const identifier = String(data.get("identifier")).trim().replace(/^@/, "");
    const password = String(data.get("password"));

    if (!identifier || !password) {
      return fail(
        {
          identifier: identifier ? undefined : "Enter your email or username.",
          password: password ? undefined : "Enter your password.",
        },
        identifier ? "password" : "identifier",
      );
    }

    setErrors({});
    setPending(true);
    try {
      const { response } = await api.POST("/auth/login", {
        body: { identifier, password },
      });
      if (response.ok) return router.replace("/chats");
      if (response.status === 401 || response.status === 422) {
        return fail({ form: "Wrong username, email or password." }, "password");
      }
      fail({
        form:
          response.status === 429
            ? "Too many attempts. Please try again later."
            : tryAgain,
      });
    } catch {
      fail({ form: tryAgain });
    }
  }

  return (
    // method="post" keeps the password out of the address bar if JavaScript hasn't loaded.
    <form ref={form} method="post" onSubmit={submit} noValidate>
      <h1 className="text-title">Welcome back</h1>
      <div className="mt-8 flex flex-col gap-5">
        <Field
          name="identifier"
          label="Email or username"
          placeholder="you@example.com"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.identifier}
          onChange={() => setErrors({ ...errors, identifier: undefined })}
        />
        <Field
          name="password"
          label="Password"
          type="password"
          placeholder="Your password"
          autoComplete="current-password"
          error={errors.password}
          onChange={() => setErrors({ ...errors, password: undefined })}
        />
        {errors.form && (
          <p role="alert" className="text-label text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" disabled={pending} className="mt-2">
          {pending ? "Logging in" : "Log in"}
        </Button>
        <p className="text-center text-label text-muted">
          New here?{" "}
          <Link href="/signup" className="text-foreground hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </form>
  );
}
