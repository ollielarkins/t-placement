import { describe, expect, it } from "vitest";
import {
  DETAILS_CHANGED,
  seenVersionsFrom,
  VERSION_FIELDS,
  verifyEmployer,
  versionsOf,
  type SeenVersions,
} from "@/lib/admin/verify";
import type { ServerClient } from "@/lib/supabase/server";

// Two times as the database writes them, to the microsecond.
const shown: SeenVersions = {
  organisation: "2026-12-04T05:15:06.123456+00:00",
  employer: "2026-12-03T22:41:09.000001+00:00",
};

const formWith = (versions: Partial<SeenVersions>) => {
  const form = new FormData();
  if (versions.organisation !== undefined) form.set("seen_organisation_version", versions.organisation);
  if (versions.employer !== undefined) form.set("seen_employer_version", versions.employer);
  return form;
};

describe("the versions of the details an admin vouches for when verifying", () => {
  it("are when the organisation and the employer's own details were last changed", () => {
    expect(versionsOf({ updated_at: shown.organisation, employer: { updated_at: shown.employer } })).toEqual(shown);
  });

  it("are missing for an organisation with no employer details", () => {
    expect(versionsOf({ updated_at: shown.organisation, employer: null })).toBeNull();
  });

  it("travel in two hidden fields and come back letter for letter", () => {
    expect(VERSION_FIELDS).toEqual({ organisation: "seen_organisation_version", employer: "seen_employer_version" });
    expect(seenVersionsFrom(formWith(shown))).toEqual(shown);
  });

  it("keep every digit the database wrote, which a JavaScript date would not", () => {
    const seen = seenVersionsFrom(formWith(shown));
    expect(seen?.organisation).toBe("2026-12-04T05:15:06.123456+00:00");
    expect(new Date(shown.organisation).toISOString()).toBe("2026-12-04T05:15:06.123Z");
  });

  it.each([
    "2026-12-04T05:15:06+00:00",
    "2026-12-04T05:15:06.1+00:00",
    "2026-12-04T05:15:06.123456Z",
    "2026-06-04T06:15:06.123456+01:00",
    "2026-12-04T05:15:06.123456+00",
  ])("accept %s, as the database may write a time", (version) => {
    expect(seenVersionsFrom(formWith({ ...shown, employer: version }))).toEqual({ ...shown, employer: version });
  });

  it("are refused when the form does not carry both", () => {
    expect(seenVersionsFrom(new FormData())).toBeNull();
    expect(seenVersionsFrom(formWith({ organisation: shown.organisation }))).toBeNull();
    expect(seenVersionsFrom(formWith({ employer: shown.employer }))).toBeNull();
    const withFile = formWith(shown);
    withFile.set("seen_employer_version", new File(["x"], "version.txt"));
    expect(seenVersionsFrom(withFile)).toBeNull();
  });

  it.each(["", "now", "2026-12-04", "2026-12-04 05:15:06+00", "2026-12-04T05:15:06.1234567+00:00", "infinity", "2026-12-04T05:15:06.123456+00:00; drop"])(
    "are refused when one is %j, which is not a time the database wrote",
    (version) => {
      expect(seenVersionsFrom(formWith({ ...shown, organisation: version }))).toBeNull();
      expect(seenVersionsFrom(formWith({ ...shown, employer: version }))).toBeNull();
    },
  );
});

// A stand-in for the database client: it answers the one call that verifyEmployer makes
// and remembers it.
function fakeClient(rpcError: { code: string; message: string } | null = null) {
  const calls: { name: string; args: unknown }[] = [];
  const client = {
    rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return { data: null, error: rpcError };
    },
  };
  return { client: client as unknown as ServerClient, calls };
}

const ORGANISATION_ID = "0b0f6a3e-8b5e-4c1c-9d3a-2f6a1b7c9e10";

describe("verifying an employer", () => {
  it("asks the database to verify exactly what the admin was shown, in one call", async () => {
    const { client, calls } = fakeClient();
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: true });
    expect(calls).toEqual([
      {
        name: "admin_verify_employer",
        args: {
          p_organisation_id: ORGANISATION_ID,
          p_organisation_version: "2026-12-04T05:15:06.123456+00:00",
          p_employer_version: "2026-12-03T22:41:09.000001+00:00",
        },
      },
    ]);
  });

  it("passes on the database's message when a detail has changed since", async () => {
    const { client } = fakeClient({ code: "P0001", message: DETAILS_CHANGED });
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message: DETAILS_CHANGED });
    expect(DETAILS_CHANGED).toBe("These details changed after you opened this page. Check them again.");
  });

  it("passes on the database's message when something is still needed", async () => {
    const message = "This employer cannot be verified yet. It still needs: a checked risk assessment.";
    const { client } = fakeClient({ code: "P0001", message });
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({ ok: false, message });
  });

  it("says the person is not allowed when the database says so in its own words", async () => {
    const { client } = fakeClient({ code: "42501", message: "permission denied for function admin_verify_employer" });
    expect(await verifyEmployer(client, ORGANISATION_ID, shown)).toEqual({
      ok: false,
      message: "You do not have permission to do that.",
    });
  });
});
