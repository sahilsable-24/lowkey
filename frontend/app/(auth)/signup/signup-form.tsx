"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FocusEvent, type FormEvent } from "react";
import { PasswordChecklist } from "@/components/auth/password-checklist";
import { RecoveryKey } from "@/components/auth/recovery-key";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { api, tryAgain } from "@/lib/api/client";
import { afterLogin } from "@/lib/api/pending-invite";
import { saveDeviceKeys } from "@/lib/crypto/device-keys";
import { createKeys, newRecoveryKey, type MyKeys } from "@/lib/crypto/keys";
import { passwordProblem } from "@/lib/password";
import {
  derivePasswordSecrets,
  kdfRounds,
  newSalt,
} from "@/lib/crypto/password-secrets";

const fields = ["username", "email", "password"] as const;
type FieldName = (typeof fields)[number];
type Values = Record<FieldName, string>;
type Errors = Partial<Record<FieldName | "form", string>>;

const help = {
  username: "Use 3 to 32 letters, numbers or underscores.",
  email: "Enter a valid email address.",
};

function clean(name: FieldName, value: string): string {
  if (name === "password") return value;
  // The hint shows "@yourname", so accept it typed that way too.
  return name === "username" ? value.trim().replace(/^@/, "") : value.trim();
}

/**
 * Checks before sending. The backend has the final say on the username and email, but it
 * never sees the password, so this is the only place the password rules are applied.
 */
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
    for (const { loc } of detail as { loc: unknown[] }[]) {
      const name = loc.at(-1);
      if (name === "username" || name === "email") errors[name] = help[name];
    }
    if (Object.keys(errors).length > 0) return errors;
  }
  return { form: tryAgain };
}

async function logIn(
  user: { id: string; username: string },
  login_code: string,
  keys: MyKeys,
) {
  await saveDeviceKeys(user.id, keys);
  const { data } = await api.POST("/auth/login", {
    body: { identifier: user.username, login_code },
  });
  return data !== undefined;
}

export function SignupForm() {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  // Set once the account exists.
  const [created, setCreated] = useState<{ recoveryKey: string; next: string }>();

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
      const password_salt = newSalt();
      const { loginCode, unlockKey } = await derivePasswordSecrets(
        values.password,
        password_salt,
        kdfRounds,
      );
      const recoveryKey = newRecoveryKey();
      const keys = await createKeys(unlockKey, recoveryKey);
      const signup = await api.POST("/auth/register", {
        body: {
          username: values.username,
          email: values.email,
          display_name: values.username,
          login_code: loginCode,
          password_salt,
          kdf_rounds: kdfRounds,
          keys: keys.forServer,
        },
      });
      if (!signup.data) {
        return fail(explain(signup.response.status, signup.error));
      }
      // The account exists from here on, so nothing below may look like a failed sign-up,
      // and the recovery key must be shown whatever happens.
      const loggedIn = await logIn(signup.data, loginCode, keys.mine).catch(
        () => false,
      );
      setCreated({ recoveryKey, next: loggedIn ? afterLogin() : "/login" });
    } catch {
      fail({ form: tryAgain });
    }
  }

  if (created) {
    return (
      <RecoveryKey
        value={created.recoveryKey}
        onSaved={() => router.replace(created.next)}
      />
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
