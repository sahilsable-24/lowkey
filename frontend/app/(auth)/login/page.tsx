import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in | LowKey" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { unlock } = await searchParams;
  return (
    <LoginForm
      notice={
        unlock === undefined
          ? undefined
          : "Log in again to unlock your messages on this device."
      }
    />
  );
}
