import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  afterJoining,
  invitationPageExplains,
  inviteHref,
  joinRefusal,
  joiningAs,
  LINK_DOES_NOT_WORK,
  offerTitle,
  tokenFrom,
  waitingLead,
} from "@/lib/team/joining";

const TOKEN = "0b1e7c52-3f6a-4d8e-9a55-2f1c7e9d4b10";

describe("the token in an invitation link", () => {
  it("is accepted when it is shaped like one", () => {
    expect(tokenFrom(TOKEN)).toBe(TOKEN);
  });

  it("is tidied: spaces around it go and capitals are lowered", () => {
    expect(tokenFrom(`  ${TOKEN.toUpperCase()}\n`)).toBe(TOKEN);
  });

  it("is nothing when it is missing, repeated or not text", () => {
    expect(tokenFrom(undefined)).toBeNull();
    expect(tokenFrom(null)).toBeNull();
    expect(tokenFrom("")).toBeNull();
    expect(tokenFrom([TOKEN, TOKEN])).toBeNull();
    expect(tokenFrom(42)).toBeNull();
    expect(tokenFrom({ token: TOKEN })).toBeNull();
    expect(tokenFrom(new File(["x"], "token.txt"))).toBeNull();
  });

  it("is nothing when it is not shaped like one", () => {
    for (const value of [
      "abc",
      TOKEN.slice(0, -1),
      `${TOKEN}0`,
      TOKEN.replaceAll("-", ""),
      `${TOKEN}' or '1'='1`,
      `${TOKEN}&next=/admin`,
      `{${TOKEN}}`,
      "../../employer",
      "0b1e7c52-3f6a-4d8e-9a55-2f1c7e9d4bzz",
    ]) {
      expect(tokenFrom(value), value).toBeNull();
    }
  });
});

describe("what an invitation offers, in words", () => {
  it("names the role in the organisation", () => {
    expect(joiningAs({ user_role: "employer", membership_role: "member" })).toBe("a member");
    expect(joiningAs({ user_role: "employer", membership_role: "admin" })).toBe("an admin");
    expect(joiningAs({ user_role: "college", membership_role: "admin" })).toBe("an admin");
    expect(joiningAs({ user_role: "dfe", membership_role: "member" })).toBe("a member");
  });

  it("calls a college's invitation to one of its students what it is", () => {
    expect(joiningAs({ user_role: "student", membership_role: null })).toBe("a student");
    // The role in the organisation means nothing for a student, whatever it holds.
    expect(joiningAs({ user_role: "student", membership_role: "member" })).toBe("a student");
  });

  it("makes the page's title from the organisation and the role", () => {
    expect(offerTitle({ organisation_name: "Test Engineering Ltd", user_role: "employer", membership_role: "member" })).toBe(
      "Join Test Engineering Ltd as a member",
    );
    expect(offerTitle({ organisation_name: "Test Engineering Ltd", user_role: "employer", membership_role: "admin" })).toBe(
      "Join Test Engineering Ltd as an admin",
    );
    expect(offerTitle({ organisation_name: "Test College", user_role: "student", membership_role: null })).toBe(
      "Join Test College as a student",
    );
  });
});

describe("where someone goes", () => {
  it("is the employer's dashboard, with a message, once they have joined an employer", () => {
    expect(afterJoining("employer")).toBe("/employer?notice=organisation-joined");
  });

  it("is the holding page for the parts of the site that are not built yet", () => {
    expect(afterJoining("college")).toBe("/coming-soon");
    expect(afterJoining("student")).toBe("/coming-soon");
    expect(afterJoining("dfe")).toBe("/coming-soon");
    expect(afterJoining("admin")).toBe("/coming-soon");
  });

  it("is the invitation's own page when the link needs explaining", () => {
    expect(inviteHref(TOKEN)).toBe(`/invite?token=${TOKEN}`);
    expect(inviteHref(null)).toBe("/invite");
  });
});

describe("when the database refuses", () => {
  it("leaves two refusals to the invitation's page, which explains them", () => {
    expect(invitationPageExplains("This invitation is invalid or has expired.")).toBe(true);
    expect(invitationPageExplains("This invitation was sent to a different email address.")).toBe(true);
  });

  it("keeps every other refusal beside the button", () => {
    expect(invitationPageExplains("You already belong to another organisation.")).toBe(false);
    expect(invitationPageExplains("This account is already set up as student.")).toBe(false);
    expect(invitationPageExplains("Something went wrong on our side. Try again in a moment.")).toBe(false);
    expect(invitationPageExplains("")).toBe(false);
  });

  it("says what to do when the person already belongs somewhere else", () => {
    expect(joinRefusal("You already belong to another organisation.")).toBe(
      "You already belong to another organisation. You can belong to one organisation at a time. Ask an admin of your organisation to remove you first, or ask to be invited at a different email address.",
    );
  });

  it("says what kind of account it is in the site's words, not the database's, and what to do", () => {
    const inOurWords = {
      student: "a student",
      employer: "an employer",
      college: "college staff",
      dfe: "Department for Education staff",
      // The database's word for T-Placement's own staff. Said as it came, on an invitation
      // to join as an admin, it would read as the role being offered.
      admin: "T-Placement staff",
    };
    for (const [kind, words] of Object.entries(inOurWords)) {
      expect(joinRefusal(`This account is already set up as ${kind}.`)).toBe(
        `This account is already set up as ${words}. It cannot join this organisation. Ask to be invited at a different email address.`,
      );
    }
  });

  it("leaves a kind of account it has no words for as the database said it", () => {
    for (const kind of ["governor", "constructor", "__proto__", "to_string"]) {
      expect(joinRefusal(`This account is already set up as ${kind}.`)).toBe(
        `This account is already set up as ${kind}. It cannot join this organisation. Ask to be invited at a different email address.`,
      );
    }
    // Only that one sentence is reworded: anything longer or shaped differently is kept.
    expect(joinRefusal("This account is already set up as student. Sign in again.")).toBe(
      "This account is already set up as student. Sign in again. It cannot join this organisation. Ask to be invited at a different email address.",
    );
  });

  it("shows any other message as it is", () => {
    expect(joinRefusal("Something went wrong on our side. Try again in a moment.")).toBe(
      "Something went wrong on our side. Try again in a moment.",
    );
    expect(joinRefusal("You do not have permission to do that.")).toBe("You do not have permission to do that.");
    expect(joinRefusal("")).toBe("");
  });
});

describe("the message for a link that cannot be used", () => {
  it("gives every reason at once and none in particular", () => {
    expect(LINK_DOES_NOT_WORK.title).toBe("This invitation cannot be used");
    expect(LINK_DOES_NOT_WORK.body).toBe(
      "The link may have been used already, cancelled or replaced by a newer one, or it may have run out. Ask the person who invited you to send a new one.",
    );
  });
});

describe("the line that says invitations are waiting", () => {
  const advice = "join it. Do not set the organisation up a second time.";

  it("speaks of one invitation as one", () => {
    expect(waitingLead(1, false)).toBe(
      `You have an invitation waiting. If it is from the organisation you work for, ${advice}`,
    );
  });

  it("counts several", () => {
    expect(waitingLead(2, false)).toBe(`You have 2 invitations waiting. If one is from the organisation you work for, ${advice}`);
    expect(waitingLead(10, false)).toBe(`You have 10 invitations waiting. If one is from the organisation you work for, ${advice}`);
  });

  it("does not give a count it cannot stand behind when some are left out", () => {
    expect(waitingLead(10, true)).toBe(
      `You have more than 10 invitations waiting. If one is from the organisation you work for, ${advice}`,
    );
  });
});

// The refusals are recognised by the database's own words. This reads the migrations and
// checks those words are still there, so a reworded message cannot quietly stop being
// recognised.
describe("the database's refusals that the app knows by their words", () => {
  const folder = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
  const sql = readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => readFileSync(`${folder}${name}`, "utf8"))
    .join("\n");

  it("are still raised by accept_invitation, word for word", () => {
    for (const message of [
      "This invitation is invalid or has expired.",
      "This invitation was sent to a different email address.",
      "You already belong to another organisation.",
      "This account is already set up as %.",
    ]) {
      expect(sql, message).toContain(`raise exception '${message}'`);
    }
  });

  it("are each handled: sent to the invitation's page, or given advice", () => {
    expect(invitationPageExplains("This invitation is invalid or has expired.")).toBe(true);
    expect(invitationPageExplains("This invitation was sent to a different email address.")).toBe(true);
    expect(joinRefusal("You already belong to another organisation.")).not.toBe("You already belong to another organisation.");
    expect(joinRefusal("This account is already set up as college.")).toBe(
      "This account is already set up as college staff. It cannot join this organisation. Ask to be invited at a different email address.",
    );
  });
});
