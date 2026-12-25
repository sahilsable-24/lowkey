const tones = [
  "bg-tone-moss",
  "bg-tone-clay",
  "bg-tone-slate",
  "bg-tone-plum",
  "bg-tone-teal",
  "bg-tone-ochre",
];

/** A person's own colour, for their avatar and for the messages they write themselves. */
export function toneOf(id: string): string {
  // The end of an id is random. The start is the time it was made.
  return tones[parseInt(id.slice(-6), 16) % tones.length];
}
