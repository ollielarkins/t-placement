import { describe, expect, it } from "vitest";
import { APPLICATION_STATUSES } from "@/lib/applications/filters";
import { threadLink } from "@/lib/messages/links";
import { authorName, sideOf } from "@/lib/messages/names";
import { aboutThread, cannotWrite, firstLine, FIRST_LINE_MAX, mostRecent, whyClosed } from "@/lib/messages/words";
import { PLACEMENT_STATUS } from "@/lib/labels";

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

describe("a conversation about an application or a placement that is over", () => {
  it("is closed once the employer has said no or the student has withdrawn, and says which", () => {
    expect(whyClosed("rejected")).toBe(
      "You told the student this application was not successful, so no more messages can be sent.",
    );
    expect(whyClosed("withdrawn")).toBe("The student withdrew this application, so no more messages can be sent.");
  });

  it("stays open in every other status", () => {
    for (const status of ["applied", "shortlisted", "offered", "accepted"] as const) {
      expect(whyClosed(status)).toBeNull();
    }
  });

  it("is closed once a placement did not go ahead or ended early, and the placement's reason comes first", () => {
    expect(whyClosed(null, "rejected")).toBe(
      "The student's college did not approve this placement, so no more messages can be sent.",
    );
    expect(whyClosed("withdrawn", "cancelled")).toBe(
      "The student cancelled this placement before their college approved it, so no more messages can be sent.",
    );
    expect(whyClosed("accepted", "ended_early")).toBe("This placement ended early, so no more messages can be sent.");
    for (const status of ["awaiting_approval", "approved", "in_progress", "paused", "complete"] as const) {
      expect(whyClosed(null, status)).toBeNull();
      expect(whyClosed("accepted", status)).toBeNull();
    }
  });

  it("has an answer for every status an application or a placement can have", () => {
    // If a status is added, these lists have to be looked at again, and so does whyClosed.
    expect([...APPLICATION_STATUSES].sort()).toEqual(
      ["accepted", "applied", "offered", "rejected", "shortlisted", "withdrawn"],
    );
    expect(Object.keys(PLACEMENT_STATUS).sort()).toEqual(
      ["approved", "awaiting_approval", "cancelled", "complete", "ended_early", "in_progress", "paused", "rejected"],
    );
  });
});

describe("whether the employer can write in a conversation", () => {
  const open = { application: "shortlisted", placement: null, organisation: "verified", studentConfirmed: true } as const;

  it("is yes while the conversation is open, the organisation verified and the student confirmed", () => {
    expect(cannotWrite(open)).toBeNull();
    expect(cannotWrite({ ...open, application: null, placement: "in_progress" })).toBeNull();
  });

  it("is no once it is closed, and the college can still read it", () => {
    expect(cannotWrite({ ...open, application: "rejected" })).toEqual({
      title: "This conversation is closed",
      lines: [
        "You told the student this application was not successful, so no more messages can be sent.",
        "The student's college can still read it.",
      ],
    });
    // Closed counts first, and the college is not said to read what it cannot.
    expect(cannotWrite({ ...open, application: "withdrawn", organisation: "suspended", studentConfirmed: false })).toEqual({
      title: "This conversation is closed",
      lines: ["The student withdrew this application, so no more messages can be sent."],
    });
  });

  it("is no while the organisation is not verified", () => {
    for (const organisation of ["pending", "rejected", "suspended"] as const) {
      expect(cannotWrite({ ...open, organisation })).toEqual({
        title: "You cannot send messages at the moment",
        lines: ["Your organisation cannot send messages while it is not verified."],
      });
    }
  });

  it("is on hold until the student's college has confirmed them", () => {
    expect(cannotWrite({ ...open, studentConfirmed: false })).toEqual({
      title: "This conversation is on hold",
      lines: ["You can write here once the student's college has confirmed them."],
    });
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
  type Thread = { threadId: string; sentAt: string };
  // A thread whose latest message was sent at so many minutes past ten.
  const at = (threadId: string, minute: number): Thread => ({
    threadId,
    sentAt: `2026-12-03T10:${String(minute).padStart(2, "0")}:00.000000+00:00`,
  });
  const ids = (threads: Thread[]) => threads.map((thread) => thread.threadId);

  it("puts applications and placements together, newest first", () => {
    const { shown, more } = mostRecent([at("a2", 20), at("a1", 50), at("p2", 10), at("p1", 40)], 50);
    expect(ids(shown)).toEqual(["a1", "p1", "a2", "p2"]);
    expect(more).toBe(false);
  });

  it("shows no more than it was asked for, and says when there are more", () => {
    const { shown, more } = mostRecent([at("a1", 50), at("a2", 20), at("p1", 40)], 2);
    expect(ids(shown)).toEqual(["a1", "p1"]);
    expect(more).toBe(true);
  });

  it("says there are no more when everything fits exactly", () => {
    expect(mostRecent([at("a1", 50), at("a2", 20)], 2)).toEqual({ shown: [at("a1", 50), at("a2", 20)], more: false });
  });

  it("has nothing to show when there are no messages", () => {
    expect(mostRecent([], 50)).toEqual({ shown: [], more: false });
  });

  it("leaves the list it was given as it was", () => {
    const given = [at("a", 10), at("b", 30)];
    mostRecent(given, 50);
    expect(ids(given)).toEqual(["a", "b"]);
  });

  it("puts messages sent at the same moment in a settled order", () => {
    expect(ids(mostRecent([at("b", 10), at("a", 10)], 50).shown)).toEqual(["a", "b"]);
    expect(ids(mostRecent([at("a", 10), at("b", 10)], 50).shown)).toEqual(["a", "b"]);
  });

  it("tells times apart to the microsecond, as written by the database", () => {
    const earlier = { threadId: "a", sentAt: "2026-12-03T10:00:00.123456+00:00" };
    const later = { threadId: "b", sentAt: "2026-12-03T10:00:00.123789+00:00" };
    expect(ids(mostRecent([earlier, later], 50).shown)).toEqual(["b", "a"]);
    // The database leaves off noughts at the end: .5 is half a second, later than .123456.
    const half = { threadId: "c", sentAt: "2026-12-03T10:00:00.5+00:00" };
    const whole = { threadId: "d", sentAt: "2026-12-03T10:00:01+00:00" };
    expect(ids(mostRecent([earlier, half, whole, later], 50).shown)).toEqual(["d", "c", "b", "a"]);
  });
});
