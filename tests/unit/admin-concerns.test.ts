import { describe, expect, it } from "vitest";
import { assembleConcerns, distinct, type ReportRow } from "@/lib/admin/concerns";

const report = (overrides: Partial<ReportRow>): ReportRow => ({
  id: "report-1",
  category: "safeguarding",
  body: "Something worried me.",
  status: "open",
  created_at: "2026-12-03T09:30:00Z",
  raised_by: "student-1",
  about_user_id: null,
  placement_id: null,
  listing_id: null,
  ...overrides,
});

const related = {
  placements: [
    { id: "placement-1", role_title: "Electrical engineering placement", student_id: "student-1", employer_id: "employer-1", invited_employer_name: null },
    { id: "placement-2", role_title: "Garage placement", student_id: "student-2", employer_id: null, invited_employer_name: "Corner Garage" },
  ],
  listings: [{ id: "listing-1", title: "Software placement", employer_id: "employer-1" }],
  organisations: [{ id: "employer-1", name: "Test Engineering Ltd" }],
  profiles: [
    { id: "student-1", full_name: "Alex Student", role: "student" as const },
    { id: "staff-1", full_name: "Chris College", role: "college" as const },
    { id: "supervisor-1", full_name: "Sam Supervisor", role: "employer" as const },
  ],
};

describe("putting a concern together with who and what it is about", () => {
  it("names the reporter, the student and the employer for a concern about a placement", () => {
    const [concern] = assembleConcerns([report({ placement_id: "placement-1", about_user_id: "supervisor-1" })], related);
    expect(concern).toEqual({
      id: "report-1",
      category: "safeguarding",
      body: "Something worried me.",
      status: "open",
      created_at: "2026-12-03T09:30:00Z",
      raisedBy: { name: "Alex Student", role: "student" },
      aboutPerson: { name: "Sam Supervisor" },
      placement: {
        roleTitle: "Electrical engineering placement",
        studentName: "Alex Student",
        employer: { id: "employer-1", name: "Test Engineering Ltd" },
      },
      listing: null,
    });
  });

  it("names the employer for a concern about a listing", () => {
    const [concern] = assembleConcerns([report({ raised_by: "staff-1", listing_id: "listing-1", category: "listing" })], related);
    expect(concern?.raisedBy).toEqual({ name: "Chris College", role: "college" });
    expect(concern?.listing).toEqual({ title: "Software placement", employer: { id: "employer-1", name: "Test Engineering Ltd" } });
    expect(concern?.placement).toBeNull();
    expect(concern?.aboutPerson).toBeNull();
  });

  it("uses the name the student gave for an employer that is not on T-Placement", () => {
    const [concern] = assembleConcerns([report({ placement_id: "placement-2" })], related);
    expect(concern?.placement).toEqual({
      roleTitle: "Garage placement",
      // Their record was not among the ones we could read.
      studentName: null,
      employer: { id: null, name: "Corner Garage" },
    });
  });

  it("says so, rather than failing, when what it points to cannot be read", () => {
    const [concern] = assembleConcerns(
      [report({ raised_by: "gone", about_user_id: "also-gone", placement_id: "deleted", listing_id: "deleted-too" })],
      related,
    );
    expect(concern?.raisedBy).toBeNull();
    expect(concern?.aboutPerson).toEqual({ name: null });
    expect(concern?.placement).toBe("missing");
    expect(concern?.listing).toBe("missing");
  });

  it("copes with an employer whose record cannot be read", () => {
    const [concern] = assembleConcerns([report({ listing_id: "listing-1" })], { ...related, organisations: [] });
    expect(concern?.listing).toEqual({ title: "Software placement", employer: null });
  });

  it("keeps the order it was given", () => {
    const concerns = assembleConcerns([report({ id: "b" }), report({ id: "a" }), report({ id: "c" })], related);
    expect(concerns.map((concern) => concern.id)).toEqual(["b", "a", "c"]);
  });

  it("never passes text through as anything but text", () => {
    const body = '<script>alert("x")</script>\nSecond line';
    expect(assembleConcerns([report({ body })], related)[0]?.body).toBe(body);
  });
});

describe("the ids to look up", () => {
  it("lists each id once and leaves out the empty ones", () => {
    expect(distinct(["a", null, "b", "a", undefined, ""])).toEqual(["a", "b"]);
    expect(distinct([])).toEqual([]);
  });
});
