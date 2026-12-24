"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FocusEvent, type FormEvent } from "react";
import { PasswordChecklist } from "@/components/password-checklist";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { api, tryAgain } from "@/lib/api";
import { passwordProblem } from "@/lib/password";

const fields = ["username", "email", "password"] as const;
type FieldName = (typeof fields)[number];
type Values = Record<FieldName, string>;
type Errors = Partial<Record<FieldName | "form", string>>;

const help = {
  username: "Use 3 to 32 letters, numbers or underscores.",
  email: "Enter a valid email address.",
};

function isField(name: unknown): name is FieldName {
  return fields.includes(name as FieldName);
}

function clean(name: FieldName, value: string): string {
  if (name === "password") return value;
  // The hint shows "@yourname", so accept it typed that way too.
  return name === "username" ? value.trim().replace(/^@/, "") : value.trim();
}

/** Quick checks before sending. The backend has the final say. */
const problem: Record<FieldName, (value: string) => string | undefined> = {
  username: (v) => (/^[A-Za-z0-9_]{3,32}$/.test(v) ? undefined : help.username),
  email: (v) => (/^\S+@\S+\.\S+$/.test(v) ? undefined : help.email),
  password: passwordProblem,
};

/** Turn a refusal from the backend into messages beside the right boxes. */
function explain(status: number, error: unknown): Errors {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (status === 409 && typeof detail === "string") {
    return { [detail.includes("email") ? "email" : "username"]: detail };
  }
  if (status === 429 && typeof detail === "string") return { form: detail };
  if (status === 422 && Array.isArray(detail)) {
    const errors: Errors = {};
    for (const { loc, msg } of detail as { loc: unknown[]; msg: string }[]) {
      const name = loc.at(-1);
      if (isField(name)) errors[name] = name === "password" ? msg : help[name];
    }
    if (Object.keys(errors).length > 0) return errors;
  }
  return { form: tryAgain };
}

export function SignupForm() {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  // Set only when the account was made but logging in afterwards failed.
  const [created, setCreated] = useState(false);

  function fail(next: Errors) {
    setPending(false);
    setErrors(next);
    const first = fields.find((name) => next[name]);
    const box = first && form.current?.elements.namedItem(first);
    if (box instanceof HTMLInputElement) box.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const read = (name: FieldName) => clean(name, String(data.get(name)));
    const values: Values = {
      username: read("username"),
      email: read("email"),
      password: read("password"),
    };

    const problems: Errors = {};
    for (const name of fields) {
      const message = problem[name](values[name]);
      if (message) problems[name] = message;
    }
    if (Object.keys(problems).length > 0) return fail(problems);

    setErrors({});
    setPending(true);
    try {
      const signup = await api.POST("/auth/register", {
        body: { ...values, display_name: values.username },
      });
      if (!signup.response.ok) {
        return fail(explain(signup.response.status, signup.error));
      }
      // The account exists from here on, so a failed login must not look like a failed sign-up.
      const loggedIn = await api
        .POST("/auth/login", {
          body: { identifier: values.username, password: values.password },
        })
        .then((login) => login.response.ok)
        .catch(() => false);
      if (loggedIn) router.replace("/chats");
      else setCreated(true);
    } catch {
      fail({ form: tryAgain });
    }
  }

  if (created) {
    return (
      <div role="status">
        <h1 className="text-title">Your account is ready</h1>
        <p className="mt-3 text-muted">Log in to start using it.</p>
        <ButtonLink href="/login" className="mt-8 w-full">
          Log in
        </ButtonLink>
      </div>
    );
  }

  const field = (name: FieldName) => ({
    name,
    error: errors[name],
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      if (name === "password") setPassword(event.target.value);
      if (errors[name]) setErrors({ ...errors, [name]: undefined });
    },
    // Check a box when moving on to another one. Not when heading for a button or link:
    // a message appearing would push it away from under the pointer.
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      const value = clean(name, event.target.value);
      if (!value || !(event.relatedTarget instanceof HTMLInputElement)) return;
      setErrors({ ...errors, [name]: problem[name](value) });
    },
  });

  return (
    // method="post" keeps the password out of the address bar if JavaScript hasn't loaded.
    <form ref={form} method="post" onSubmit={submit} noValidate>
      <h1 className="text-title">Create your account</h1>
      <div className="mt-8 flex flex-col gap-5">
        <Field
          {...field("username")}
          label="Username"
          placeholder="@yourname"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Field
          {...field("email")}
          label="Email"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
        />
        <Field
          {...field("password")}
          label="Password"
          type="password"
          placeholder="At least 8 characters"
          autoComplete="new-password"
          hint={<PasswordChecklist password={password} />}
        />
        {errors.form && (
          <p role="alert" className="text-label text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" disabled={pending} className="mt-2">
          {pending ? "Creating account" : "Create account"}
        </Button>
        <p className="text-center text-label text-muted">
          Already have an account?{" "}
          <Link href="/login" className="text-foreground hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </form>
  );
}
