/** The brand line, used on the front page and beside the sign-up form. */
export function Statement({ as: Heading = "p" }: { as?: "h1" | "p" }) {
  return (
    <div className="text-center">
      <Heading className="text-display">
        keep it
        <br />
        <span className="text-muted">lowkey.</span>
      </Heading>
      <p className="mt-8 text-heading font-normal text-muted">
        Chat with the people who matter. Nothing else.
      </p>
    </div>
  );
}
