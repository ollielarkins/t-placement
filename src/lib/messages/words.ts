// Wording and sorting for the list of conversations on the messages page. Nothing here
// reads the database, so all of it is unit-tested.

// What a conversation is about. Every application has one thread and every placement has
// another; `title` is the listing's title or the placement's role.
export type ThreadAbout = { kind: "application" | "placement"; id: string; title: string };

// "Application: Electrical engineering placement" or "Placement: Workshop assistant".
export function aboutThread(about: Pick<ThreadAbout, "kind" | "title">): string {
  return `${about.kind === "application" ? "Application" : "Placement"}: ${about.title}`;
}

// As much of a message as the list shows.
export const FIRST_LINE_MAX = 120;

// The first line of a message that has anything on it, with runs of spaces closed up. It
// ends in "…" when the message goes on: the line was cut short, or more lines follow.
// A message with no words in it at all gives "".
export function firstLine(body: string, max: number = FIRST_LINE_MAX): string {
  const lines = body
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
  const [first] = lines;
  if (first === undefined) return "";
  // Counted in whole characters, so that an emoji or an accented letter is never cut in half.
  const letters = Array.from(first);
  if (letters.length <= max) return lines.length > 1 ? `${first} …` : first;
  const cut = letters.slice(0, max).join("");
  // Back to the end of the last whole word, unless that would lose most of the line.
  const space = cut.lastIndexOf(" ");
  return `${(space >= max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// What one search for the latest messages came back with: the last message of each thread
// it found, newest first, and whether it stopped before reaching the oldest (`cut`).
export type Latest<Message> = { found: Message[]; cut: boolean };

const time = (moment: string) => Date.parse(moment) || 0;

// Puts several such searches together: the `most` most recently active threads, newest
// first, and whether there are (or may be) more than are shown.
//
// A search that stopped early knows nothing about threads older than the last one it
// found. Anything another search found that is older than that cannot be put in its right
// place, so it is left out rather than shown as if nothing came between.
export function newestOf<Message extends { threadId: string; sentAt: string }>(
  searches: readonly Latest<Message>[],
  most: number,
): { shown: Message[]; more: boolean } {
  const edges = searches.flatMap((search) => {
    const last = search.found.at(-1);
    return search.cut && last ? [time(last.sentAt)] : [];
  });
  const edge = edges.length > 0 ? Math.max(...edges) : null;
  const known = searches
    .flatMap((search) => search.found)
    .filter((message) => edge === null || time(message.sentAt) >= edge)
    .sort((a, b) => time(b.sentAt) - time(a.sentAt) || (a.threadId < b.threadId ? -1 : a.threadId > b.threadId ? 1 : 0));
  return { shown: known.slice(0, most), more: known.length > most || searches.some((search) => search.cut) };
}
