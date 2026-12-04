import { describe, expect, it } from "vitest";
import { messageSchema, MESSAGE_MAX, MESSAGES_A_MINUTE } from "@/lib/messages/form";
import { authorName, deletedAuthorName } from "@/lib/messages/names";

describe("who wrote a message whose account has since been deleted", () => {
  it("says so, with the side the message came from", () => {
    expect(deletedAuthorName("student")).toBe("Deleted account, student");
    expect(deletedAuthorName("college")).toBe("Deleted account, college staff");
    expect(deletedAuthorName("tplacement")).toBe("Deleted account, T-Placement");
  });

  it("shows a former colleague the way a colleague is shown, with no side", () => {
    expect(deletedAuthorName("employer")).toBe("Deleted account");
  });

  it.each([null, undefined, "", "other", "toString", "hasOwnProperty"])("copes with the side %j", (side) => {
    expect(deletedAuthorName(side)).toBe("Deleted account");
  });
});

describe("who wrote a message, as the employer reading it sees them", () => {
  it("marks the reader's own messages", () => {
    expect(authorName({ full_name: "Sam Tester", side: "employer" }, true)).toBe("Sam Tester (you)");
  });

  it("shows a colleague by name alone", () => {
    expect(authorName({ full_name: "Robin Colleague", side: "employer" }, false)).toBe("Robin Colleague");
  });

  it("says which side everyone else is on", () => {
    expect(authorName({ full_name: "Alex Student", side: "student" }, false)).toBe("Alex Student, student");
    expect(authorName({ full_name: "Chris College", side: "college" }, false)).toBe("Chris College, college staff");
    expect(authorName({ full_name: "Pat Admin", side: "tplacement" }, false)).toBe("Pat Admin, T-Placement");
  });

  it("shows someone with no known side by name alone", () => {
    expect(authorName({ full_name: "Dee Official", side: "other" }, false)).toBe("Dee Official");
    expect(authorName({ full_name: "Dee Official", side: "constructor" }, false)).toBe("Dee Official");
  });

  it.each([
    [{ full_name: null, side: "student" }, "The student"],
    [{ full_name: "", side: "employer" }, "A colleague"],
    [{ full_name: "   ", side: "college" }, "A member of college staff"],
    [{ full_name: null, side: "tplacement" }, "T-Placement"],
    [{ full_name: null, side: "other" }, "Someone on this thread"],
    [{ full_name: null, side: "toString" }, "Someone on this thread"],
    [undefined, "Someone on this thread"],
  ])("never shows a blank name: %j", (participant, expected) => {
    expect(authorName(participant, false)).toBe(expected);
  });

  it("calls the reader 'You' when their own name is missing", () => {
    expect(authorName({ full_name: null, side: "employer" }, true)).toBe("You");
    expect(authorName(undefined, true)).toBe("You");
  });

  it("tidies spaces round a name", () => {
    expect(authorName({ full_name: "  Alex Student ", side: "student" }, false)).toBe("Alex Student, student");
  });
});

describe("a message", () => {
  const errorFor = (body: string | undefined) => {
    const result = messageSchema.safeParse(body === undefined ? {} : { body });
    return result.success ? null : result.error.issues[0]?.message;
  };

  it("has to say something", () => {
    expect(errorFor(undefined)).toBe("Write a message");
    expect(errorFor("")).toBe("Write a message");
    expect(errorFor("\u200b\u200b")).toBe("Write a message");
  });

  it("can be up to 5,000 characters, as the database counts them", () => {
    expect(MESSAGE_MAX).toBe(5000);
    expect(errorFor("x".repeat(5000))).toBeNull();
    expect(errorFor("x".repeat(5001))).toBe("Write a shorter message, 5,000 characters or fewer");
    // 5,000 emoji are 5,000 characters to Postgres, though 10,000 to JavaScript's .length.
    expect(errorFor("🙂".repeat(5000))).toBeNull();
    expect(errorFor("🙂".repeat(5001))).toBe("Write a shorter message, 5,000 characters or fewer");
  });

  it("counts and keeps a line break as one character", () => {
    expect(errorFor(`${"x".repeat(2499)}\r\n${"y".repeat(2500)}`)).toBeNull();
    expect(messageSchema.parse({ body: "Line one.\r\nLine two." })).toEqual({ body: "Line one.\nLine two." });
  });

  it("is kept exactly as written otherwise: nothing in it is treated as HTML here", () => {
    const body = "<b>Bring</b> boots & a pen <script>alert(1)</script>";
    expect(messageSchema.parse({ body })).toEqual({ body });
  });

  it("is limited to ten a minute from one person", () => {
    expect(MESSAGES_A_MINUTE).toBe(10);
  });
});
