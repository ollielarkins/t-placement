import { describe, expect, it } from "vitest";
import {
  DETAILS_CHANGED,
  detailsToCheck,
  sameDetails,
  SEEN_FIELDS,
  seenDetailsFrom,
  seenFieldName,
  verifyEmployer,
  type SeenDetails,
} from "@/lib/admin/verify";
import type { ServerClient } from "@/lib/supabase/server";

const organisation = {
  name: "Test Engineering Ltd",
  employer: {
    companies_house_number: "01234567",
    charity_number: null,
    safeguarding_lead_name: "Jo Safeguard",
    safeguarding_lead_email: "jo@example.test",
  },
};

const shown: SeenDetails = {
  name: "Test Engineering Ltd",
  companies_house_number: "01234567",
  charity_number: "",
  safeguarding_lead_name: "Jo Safeguard",
  safeguarding_lead_email: "jo@example.test",
};

const formWith = (details: Partial<SeenDetails>) => {
  const form = new FormData();
  for (const [field, value] of Object.entries(details)) form.set(`seen_${field}`, value);
  return form;
};

describe("the details an admin vouches for when verifying", () => {
  it("are the name, both numbers and the safeguarding lead", () => {
    expect(SEEN_FIELDS).toEqual(["name", "companies_house_number", "charity_number", "safeguarding_lead_name", "safeguarding_lead_email"]);
    expect(detailsToCheck(organisation)).toEqual(shown);
  });

  it("write a missing answer as an empty one", () => {
    expect(detailsToCheck({ name: "Solo Trader", employer: null })).toEqual({
      name: "Solo Trader",
      companies_house_number: "",
      charity_number: "",
      safeguarding_lead_name: "",
      safeguarding_lead_email: "",
    });
  });

  it("travel in the form and come back as they were sent", () => {
    expect(seenFieldName("charity_number")).toBe("seen_charity_number");
    expect(seenDetailsFrom(formWith(shown))).toEqual(shown);
  });

  it("are refused when the form does not carry all of them", () => {
    const allButOne = Object.fromEntries(Object.entries(shown).filter(([field]) => field !== "charity_number"));
    expect(seenDetailsFrom(formWith(allButOne))).toBeNull();
    expect(seenDetailsFrom(new FormData())).toBeNull();
    const withFile = formWith(shown);
    withFile.set("seen_name", new File(["x"], "name.txt"));
    expect(seenDetailsFrom(withFile)).toBeNull();
  });
});

describe("comparing what the admin saw with what is there now", () => {
  it("passes when nothing has changed", () => {
    expect(sameDetails(shown, detailsToCheck(organisation))).toBe(true);
  });

  it.each(SEEN_FIELDS)("notices a change to %s", (field) => {
    expect(sameDetails(shown, { ...shown, [field]: `${shown[field]}x` })).toBe(false);
  });

  it("notices a detail that was added or taken away", () => {
    expect(sameDetails(shown, { ...shown, charity_number: "1234567" })).toBe(false);
    expect(sameDetails(shown, { ...shown, companies_house_number: "" })).toBe(false);
  });

  it("treats a different capital letter or an extra space as a change", () => {
    expect(sameDetails(shown, { ...shown, name: "Test engineering Ltd" })).toBe(false);
    expect(sameDetails(shown, { ...shown, safeguarding_lead_email: "Jo@example.test" })).toBe(false);
    expect(sameDetails(shown, { ...shown, name: "Test Engineering Ltd " })).toBe(false);
  });

  it("does not mind how a browser writes a line break", () => {
    expect(sameDetails({ ...shown, name: "Two\r\nLines" }, { ...shown, name: "Two\nLines" })).toBe(true);
  });
});

// A stand-in for the database client: it answers the one read and the one call that
// verifyEmployer makes, and remembers whether the call was made.
function fakeClient(current: typeof organisation | null, rpcError: { code: string; message: string } | null = null) {
  const calls: { name: string; args: unknown }[] = [];
  const read = { data: current, error: null };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => read };
  const client = {
    from: () => query,
    rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return { data: null, error: rpcError };
    },
  };
  return { client: client as unknown as ServerClient, calls };
}

const ORGANISATION_ID = "0b0f6a3e-8b5e-4c1c-9d3a-2f6a1b7c9e10";

describe("verifying an employer", () => {
  it("marks it verified when the details are the ones the admin was shown", async () => {
    const { client, calls } = fakeClient(organisation);
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: true });
    expect(calls).toEqual([
      { name: "admin_set_organisation_status", args: { p_organisation_id: ORGANISATION_ID, p_status: "verified" } },
    ]);
  });

  it("refuses, and changes nothing, when a detail has changed since", async () => {
    const renamed = { ...organisation, name: "Another Name Ltd" };
    const { client, calls } = fakeClient(renamed);
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message: DETAILS_CHANGED });
    expect(DETAILS_CHANGED).toBe("These details changed after you opened this page. Check them again.");
    expect(calls).toEqual([]);
  });

  it("refuses when the safeguarding lead's email address has changed", async () => {
    const { client, calls } = fakeClient({ ...organisation, employer: { ...organisation.employer, safeguarding_lead_email: "someone.else@example.test" } });
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message: DETAILS_CHANGED });
    expect(calls).toEqual([]);
  });

  it("refuses when there is no such employer", async () => {
    const { client, calls } = fakeClient(null);
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message: "Organisation not found." });
    expect(calls).toEqual([]);
  });

  it("passes on the database's message when it refuses", async () => {
    const message = "This employer cannot be verified yet. It still needs: a checked risk assessment.";
    const { client } = fakeClient(organisation, { code: "P0001", message });
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message });
  });
});
