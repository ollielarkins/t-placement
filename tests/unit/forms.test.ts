import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CHECK_FIELDS, formError, formValues, parseForm } from "@/lib/forms";

function form(entries: [string, string | Blob][]): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe("reading a submitted form", () => {
  it("trims text answers", () => {
    expect(formValues(form([["name", "  Sam  "]]))).toEqual({ name: "Sam" });
  });

  it("leaves out files and the fields Next.js adds for itself", () => {
    const data = form([
      ["name", "Sam"],
      ["document", new Blob(["hello"], { type: "application/pdf" })],
      ["$ACTION_ID_abc", ""],
      ["$ACTION_REF_1", ""],
    ]);
    expect(formValues(data)).toEqual({ name: "Sam" });
  });

  it("joins a group of tick boxes with commas", () => {
    expect(formValues(form([["days", "mon"], ["days", "tue"], ["days", "fri"]]))).toEqual({ days: "mon,tue,fri" });
  });

  it("can leave named fields out", () => {
    expect(formValues(form([["email", "sam@example.test"], ["password", "secret words"]]), ["password"])).toEqual({
      email: "sam@example.test",
    });
  });
});

describe("checking a submitted form", () => {
  const schema = z.object({
    email: z.string().min(1, "Enter your email address").pipe(z.email("Enter a real email address")),
    password: z.string().min(10, "Choose a longer password"),
  });

  it("returns the checked answers when they are all fine", () => {
    const parsed = parseForm(schema, form([["email", " sam@example.test "], ["password", "long enough words"]]));
    expect(parsed.state).toBeUndefined();
    expect(parsed.data).toEqual({ email: "sam@example.test", password: "long enough words" });
  });

  it("returns one message per field, the first problem found", () => {
    const parsed = parseForm(schema, form([["email", ""], ["password", "short"]]));
    expect(parsed.data).toBeUndefined();
    expect(parsed.state).toEqual({
      message: CHECK_FIELDS,
      fieldErrors: { email: "Enter your email address", password: "Choose a longer password" },
      values: { email: "", password: "short" },
    });
  });

  it("never sends secret answers back to the page", () => {
    const parsed = parseForm(schema, form([["email", "nope"], ["password", "short"]]), { secret: ["password"] });
    expect(parsed.state?.values).toEqual({ email: "nope" });
    expect(parsed.state?.fieldErrors?.password).toBe("Choose a longer password");
  });

  it("reports a missing field", () => {
    const parsed = parseForm(schema, form([["email", "sam@example.test"]]));
    expect(Object.keys(parsed.state?.fieldErrors ?? {})).toEqual(["password"]);
  });
});

describe("a failed action", () => {
  it("carries the message and the answers to keep", () => {
    const data = form([["email", "sam@example.test"], ["password", "secret words"]]);
    expect(formError("That did not work.", data, ["password"])).toEqual({
      message: "That did not work.",
      values: { email: "sam@example.test" },
    });
  });

  it("works without a form", () => {
    expect(formError("That did not work.")).toEqual({ message: "That did not work.", values: undefined });
  });
});
