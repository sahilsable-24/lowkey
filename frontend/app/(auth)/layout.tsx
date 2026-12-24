import { Logo } from "@/components/brand/logo";
import { Statement } from "@/components/brand/statement";

/** Brand panel on the left, form on the right. Phones only get the form. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="@container relative hidden place-items-center bg-surface-1 px-6 lg:grid">
        <div className="absolute top-14 left-14">
          <Logo />
        </div>
        <Statement />
      </aside>
      <main className="flex flex-col px-6 py-6 lg:py-14">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="m-auto w-full max-w-[380px] py-10">{children}</div>
      </main>
    </div>
  );
}
