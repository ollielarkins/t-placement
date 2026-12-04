import { describe, expect, it } from "vitest";
import { MEMBERSHIP_ROLE_IN_A_SENTENCE, MEMBERSHIP_ROLES } from "@/lib/labels";
import { inviteSchema, roleSchema } from "@/lib/team/forms";
import { hasExpired, invitationLink, sendInstruction, whyCannotInvite } from "@/lib/team/invitations";
import { cancelInvitationHref, changeRoleHref, removeMemberHref, teamHref } from "@/lib/team/links";
import { TEAM_NOTICES } from "@/lib/team/notices";
import { ROLE_HINTS, roleFrom, ROLES } from "@/lib/team/roles";

const errorsFor = (
  schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } },
  answers: unknown,
) => {
  const result = schema.safeParse(answers);
  return result.success ? {} : Object.fromEntries((result.error?.issues ?? []).map((issue) => [String(issue.path[0]), issue.message]));
};

const ID = "0b1e7c52-3f6a-4d8e-9a55-2f1c7e9d4b10";

describe("inviting someone", () => {
  it("takes an email address and a role", () => {
    expect(inviteSchema.parse({ email: "robin.colleague@example.test", role: "member" })).toEqual({
      email: "robin.colleague@example.test",
      role: "member",
    });
    expect(inviteSchema.parse({ email: "robin@example.test", role: "admin" }).role).toBe("admin");
  });

  it("asks for both when neither is given", () => {
    expect(errorsFor(inviteSchema, {})).toEqual({ email: "Enter their email address", role: "Choose a role" });
    expect(errorsFor(inviteSchema, { email: "", role: "" })).toEqual({ email: "Enter their email address", role: "Choose a role" });
  });

  it.each(["robin", "robin@", "@example.test", "robin at example.test", "robin@example", "a@b.test, c@d.test", "robin@exam ple.test"])(
    "refuses %j as an email address",
    (email) => {
      expect(errorsFor(inviteSchema, { email, role: "member" })).toEqual({
        email: "Enter an email address in the correct format, like name@example.com",
      });
    },
  );

  it("refuses an address longer than an email address can be", () => {
    const email = `${"a".repeat(250)}@example.test`;
    expect(errorsFor(inviteSchema, { email, role: "member" })).toEqual({ email: "Enter a shorter email address" });
  });

  it.each(["owner", "Admin", "member ", "employer", "admin,member"])("refuses %j as a role", (role) => {
    expect(errorsFor(inviteSchema, { email: "robin@example.test", role })).toEqual({ role: "Choose a role" });
    expect(errorsFor(roleSchema, { role })).toEqual({ role: "Choose a role" });
  });

  it("drops anything else that was sent with the form", () => {
    expect(inviteSchema.parse({ email: "robin@example.test", role: "member", organisation_id: ID, user_role: "admin" })).toEqual({
      email: "robin@example.test",
      role: "member",
    });
    expect(roleSchema.parse({ role: "admin", user_id: ID })).toEqual({ role: "admin" });
  });
});

describe("roles", () => {
  it("lists member first, then admin", () => {
    expect(ROLES).toEqual(["member", "admin"]);
  });

  it("has words for each role, on its own, in a sentence and for what it can do", () => {
    for (const role of ROLES) {
      expect(MEMBERSHIP_ROLES[role]).toBeTruthy();
      expect(MEMBERSHIP_ROLE_IN_A_SENTENCE[role]).toMatch(/^an? /);
      expect(ROLE_HINTS[role]).toMatch(/^Can /);
    }
  });

  it("only takes a real role from a form", () => {
    expect(roleFrom("member")).toBe("member");
    expect(roleFrom("admin")).toBe("admin");
    for (const value of ["", "Admin", "owner", "admin ", null, undefined, 1, ["admin"]]) {
      expect(roleFrom(value)).toBeNull();
    }
  });
});

describe("an invitation link", () => {
  it("is the site's own address with the token", () => {
    expect(invitationLink("https://tplacement.co.uk", ID)).toBe(`https://tplacement.co.uk/invite?token=${ID}`);
    expect(invitationLink("http://localhost:3001", ID)).toBe(`http://localhost:3001/invite?token=${ID}`);
  });

  it("cannot be bent by a strange token", () => {
    expect(invitationLink("https://tplacement.co.uk", "a&next=//elsewhere.test#x")).toBe(
      "https://tplacement.co.uk/invite?token=a%26next%3D%2F%2Felsewhere.test%23x",
    );
  });

  it("works up to and including the moment it runs out, as the database counts", () => {
    const end = "2026-12-17T14:05:00.000Z";
    expect(hasExpired(end, new Date("2026-12-17T14:04:59.999Z"))).toBe(false);
    expect(hasExpired(end, new Date("2026-12-17T14:05:00.000Z"))).toBe(false);
    expect(hasExpired(end, new Date("2026-12-17T14:05:00.001Z"))).toBe(true);
  });

  it("reads the time the way the database writes it", () => {
    expect(hasExpired("2026-12-17T23:33:32.502614+00:00", new Date("2026-12-17T23:33:32.000Z"))).toBe(false);
    expect(hasExpired("2026-12-17T23:33:32.502614+00:00", new Date("2026-12-17T23:33:33.000Z"))).toBe(true);
  });

  it("treats a date it cannot read as run out", () => {
    expect(hasExpired("not a date", new Date("2026-12-17T14:05:00.000Z"))).toBe(true);
  });

  it("says who to send it to and how long it lasts, in UK time", () => {
    expect(sendInstruction("robin@example.test", "2026-12-17T14:05:00Z")).toBe(
      "Send this link to robin@example.test. It works once, only for that email address, until 17 December 2026 at 14:05.",
    );
    // British Summer Time: an hour ahead of UTC.
    expect(sendInstruction("robin@example.test", "2027-06-17T14:05:00Z")).toBe(
      "Send this link to robin@example.test. It works once, only for that email address, until 17 June 2027 at 15:05.",
    );
  });
});

describe("who can invite", () => {
  it("is only a verified organisation, and the others are told why", () => {
    expect(whyCannotInvite("verified")).toBeNull();
    expect(whyCannotInvite("pending")).toBe("You can invite colleagues once your organisation is verified.");
    expect(whyCannotInvite("rejected")).toBe("You can invite colleagues once your organisation is verified.");
    expect(whyCannotInvite("suspended")).toBe("You cannot invite anyone while your organisation is suspended.");
  });
});

describe("addresses of the team pages", () => {
  it("is the plain address for the first page with nothing to say", () => {
    expect(teamHref()).toBe("/employer/team");
    expect(teamHref({ page: 1 })).toBe("/employer/team");
  });

  it("carries the page, a notice and a new invitation", () => {
    expect(teamHref({ page: 3 })).toBe("/employer/team?page=3");
    expect(teamHref({ notice: "role-saved" })).toBe("/employer/team?notice=role-saved");
    expect(teamHref({ invited: ID })).toBe(`/employer/team?invited=${ID}`);
    expect(teamHref({ page: 2, notice: "member-removed" })).toBe("/employer/team?page=2&notice=member-removed");
  });

  it("escapes what it is given", () => {
    expect(teamHref({ notice: "a&b=c#d" })).toBe("/employer/team?notice=a%26b%3Dc%23d");
  });

  it("names the pages for one member and one invitation", () => {
    expect(changeRoleHref(ID)).toBe(`/employer/team/members/${ID}/role`);
    expect(removeMemberHref(ID)).toBe(`/employer/team/members/${ID}/remove`);
    expect(cancelInvitationHref(ID)).toBe(`/employer/team/invitations/${ID}/cancel`);
  });

  it("has a message for every notice the actions send", () => {
    for (const key of ["role-saved", "member-removed", "invitation-cancelled"]) {
      expect(TEAM_NOTICES[key]).toBeTruthy();
    }
  });
});
