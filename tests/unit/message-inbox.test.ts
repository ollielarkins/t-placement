import { describe, expect, it } from "vitest";
import { threadLink } from "@/lib/messages/links";
import { authorName, sideOf } from "@/lib/messages/names";
import { aboutThread, firstLine, FIRST_LINE_MAX, newestOf, type Latest } from "@/lib/messages/words";

describe("the first line of a message, for the list of conversations", () => {
  it("is the whole message when it is one short line", () => {
    expect(firstLine("What time should I arrive?")).toBe("What time should I arrive?");
  });

  it("stops at the first line break and shows that the message goes on", () => {
    expect(firstLine("Please come to reception for 9 o'clock.\nAsk for Sam.")).toBe("Please come to reception for 9 o'clock. …");
    expect(firstLine("Line one\r\nLine two")).toBe("Line one …");
    expect(firstLine("Line one\rLine two")).toBe("Line one …");
  });

  it("skips lines with nothing on them", () => {
    expect(firstLine("\n\n   \nHello there\n")).toBe("Hello there");
    expect(firstLine("Hello there\n\n  \n")).toBe("Hello there");
  });

  it("closes up runs of spaces and tabs", () => {
    expect(firstLine("  Bring \t your    boots  ")).toBe("Bring your boots");
  });

  it("cuts a long line at the end of a word", () => {
    const line = "word ".repeat(40).trim();
    const shown = firstLine(line);
    expect(FIRST_LINE_MAX).toBe(120);
    expect(shown).toBe(`${"word ".repeat(24).trim()}…`);
    expect(Array.from(shown).length).toBeLessThanOrEqual(FIRST_LINE_MAX + 1);
  });

  it("cuts a line with no spaces where it must", () => {
    expect(firstLine("x".repeat(500))).toBe(`${"x".repeat(120)}…`);
    expect(firstLine("x".repeat(120))).toBe("x".repeat(120));
    expect(firstLine(`${"x".repeat(100)} ${"y".repeat(100)}`)).toBe(`${"x".repeat(100)}…`);
    // A space too near the start is not worth going back to.
    expect(firstLine(`Hi ${"y".repeat(200)}`)).toBe(`Hi ${"y".repeat(117)}…`);
  });

  it("never cuts a character in half", () => {
    expect(firstLine("🙂".repeat(200), 5)).toBe("🙂🙂🙂🙂🙂…");
    expect(firstLine("🙂".repeat(5), 5)).toBe("🙂🙂🙂🙂🙂");
  });

  it("gives nothing for a message with no words in it", () => {
    expect(firstLine("")).toBe("");
    expect(firstLine(" \n\t\n ")).toBe("");
  });

  it("leaves anything that looks like HTML as the text it is", () => {
    expect(firstLine("<b>Bring</b> boots & a pen <script>alert(1)</script>")).toBe("<b>Bring</b> boots & a pen <script>alert(1)</script>");
  });
});

describe("what a conversation is about", () => {
  it("names the application's listing or the placement's role", () => {
    expect(aboutThread({ kind: "application", title: "Electrical engineering placement" })).toBe(
      "Application: Electrical engineering placement",
    );
    expect(aboutThread({ kind: "placement", title: "Workshop assistant" })).toBe("Placement: Workshop assistant");
  });

  it("leads to the messages on that application's or that placement's page", () => {
    const id = "0b9d6a52-3c1e-4f8a-9a44-2f6f0c1d7e11";
    expect(threadLink({ kind: "application", id })).toBe(`/employer/applications/${id}#messages`);
    expect(threadLink({ kind: "placement", id })).toBe(`/employer/placements/${id}#messages`);
  });
});

describe("the side of a thread someone is on, from the role on their profile", () => {
  it("matches what the database says about people who have written on a thread", () => {
    expect(sideOf("student")).toBe("student");
    expect(sideOf("employer")).toBe("employer");
    expect(sideOf("college")).toBe("college");
    expect(sideOf("admin")).toBe("tplacement");
    expect(sideOf("dfe")).toBe("other");
    expect(sideOf(null)).toBe("other");
    expect(sideOf(undefined)).toBe("other");
  });

  it("gives names the same way the thread does", () => {
    expect(authorName({ full_name: "Robin Colleague", side: sideOf("employer") }, false)).toBe("Robin Colleague");
    expect(authorName({ full_name: "Alex Student", side: sideOf("student") }, false)).toBe("Alex Student, student");
    expect(authorName({ full_name: "Pat Admin", side: sideOf("admin") }, false)).toBe("Pat Admin, T-Placement");
  });
});

describe("putting the latest conversations in order", () => {
  type Message = { threadId: string; sentAt: string };
  // A message sent at so many minutes past ten.
  const at = (threadId: string, minute: number): Message => ({
    threadId,
    sentAt: `2026-12-03T10:${String(minute).padStart(2, "0")}:00.000000+00:00`,
  });
  const whole = (...found: Message[]): Latest<Message> => ({ found, cut: false });
  const cut = (...found: Message[]): Latest<Message> => ({ found, cut: true });
  const ids = (messages: Message[]) => messages.map((message) => message.threadId);

  it("merges applications and placements, newest first", () => {
    const { shown, more } = newestOf([whole(at("a1", 50), at("a2", 20)), whole(at("p1", 40), at("p2", 10))], 50);
    expect(ids(shown)).toEqual(["a1", "p1", "a2", "p2"]);
    expect(more).toBe(false);
  });

  it("shows no more than it was asked for, and says when there are more", () => {
    const { shown, more } = newestOf([whole(at("a1", 50), at("a2", 20)), whole(at("p1", 40))], 2);
    expect(ids(shown)).toEqual(["a1", "p1"]);
    expect(more).toBe(true);
  });

  it("says there are no more when everything fits exactly", () => {
    expect(newestOf([whole(at("a1", 50), at("a2", 20))], 2)).toEqual({ shown: [at("a1", 50), at("a2", 20)], more: false });
  });

  it("has nothing to show when there are no messages", () => {
    expect(newestOf([whole(), whole()], 50)).toEqual({ shown: [], more: false });
  });

  it("says there may be more when a search stopped early", () => {
    const { shown, more } = newestOf([cut(at("a1", 50), at("a2", 40)), whole()], 50);
    expect(ids(shown)).toEqual(["a1", "a2"]);
    expect(more).toBe(true);
  });

  it("leaves out what cannot be put in its right place", () => {
    // The search of applications stopped at 10:40. A placement's message from 10:30 might
    // have applications between it and the rest, so it is not shown.
    const { shown, more } = newestOf([cut(at("a1", 50), at("a2", 40)), whole(at("p1", 45), at("p2", 30))], 50);
    expect(ids(shown)).toEqual(["a1", "p1", "a2"]);
    expect(more).toBe(true);
  });

  it("goes by the later edge when both searches stopped early", () => {
    const { shown } = newestOf([cut(at("a1", 50), at("a2", 20)), cut(at("p1", 45), at("p2", 30))], 50);
    expect(ids(shown)).toEqual(["a1", "p1", "p2"]);
  });

  it("puts messages sent at the same moment in a settled order", () => {
    const first = newestOf([whole(at("b", 10)), whole(at("a", 10))], 50);
    const second = newestOf([whole(at("a", 10)), whole(at("b", 10))], 50);
    expect(ids(first.shown)).toEqual(["a", "b"]);
    expect(ids(second.shown)).toEqual(["a", "b"]);
  });

  it("tells times apart to the microsecond's nearest millisecond, as written by the database", () => {
    const earlier = { threadId: "a", sentAt: "2026-12-03T10:00:00.123456+00:00" };
    const later = { threadId: "b", sentAt: "2026-12-03T10:00:00.124001+00:00" };
    expect(ids(newestOf([whole(earlier), whole(later)], 50).shown)).toEqual(["b", "a"]);
  });
});
