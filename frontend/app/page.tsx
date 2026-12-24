import { Logo } from "@/components/brand/logo";
import { Statement } from "@/components/brand/statement";
import { ButtonLink } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="relative grid min-h-dvh place-items-center px-6 py-24">
      <div className="absolute top-6 left-6 md:top-14 md:left-14">
        <Logo />
      </div>
      <div className="flex flex-col items-center gap-10">
        <Statement as="h1" />
        <div className="flex gap-3">
          <ButtonLink href="/signup">Create account</ButtonLink>
          <ButtonLink href="/login" variant="secondary">
            Log in
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
