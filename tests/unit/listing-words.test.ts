import { describe, expect, it } from "vitest";
import { listingStatusFilter } from "@/lib/listings/filters";
import { isUuid } from "@/lib/listings/ids";
import {
  closeListingLink,
  deleteListingLink,
  editListingLink,
  listingLink,
  listingsLink,
  withQuery,
} from "@/lib/listings/links";
import { pageOf } from "@/lib/listings/paging";
import {
  addressLine,
  applicationsCount,
  dateRange,
  placesCount,
  placesFilled,
  placesSummary,
  tooFewPlaces,
} from "@/lib/listings/words";

describe("wording about listings", () => {
  it("writes the dates a placement runs between", () => {
    expect(dateRange("2027-01-18", "2027-04-30")).toBe("18 January 2027 to 30 April 2027");
    expect(dateRange("2027-01-18", "2027-01-18")).toBe("18 January 2027");
    expect(dateRange("2027-01-18", null)).toBe("From 18 January 2027");
    expect(dateRange(null, "2027-04-30")).toBe("Until 30 April 2027");
    expect(dateRange(null, null)).toBe("");
  });

  it("writes the address on one line, leaving out what is missing", () => {
    expect(addressLine({ address_line1: "1 Test Street", town: "Bedford", postcode: "MK40 1AB" })).toBe("1 Test Street, Bedford, MK40 1AB");
    expect(addressLine({ address_line1: null, town: "Bedford", postcode: null })).toBe("Bedford");
    expect(addressLine({ address_line1: null, town: null, postcode: null })).toBe("");
  });

  it("counts places and applications in words", () => {
    expect(placesCount(1)).toBe("1 place");
    expect(placesCount(3)).toBe("3 places");
    expect(applicationsCount(0, 0)).toBe("No applications yet");
    expect(applicationsCount(1, 0)).toBe("1 application");
    expect(applicationsCount(1, 1)).toBe("1 application, 1 new");
    expect(applicationsCount(12, 3)).toBe("12 applications, 3 new");
  });

  it("says when every place is taken, and nothing while there is room", () => {
    expect(placesFilled(2, 2)).toBe("All 2 places are filled.");
    expect(placesFilled(1, 1)).toBe("The only place is filled.");
    expect(placesFilled(2, 1)).toBeNull();
    expect(placesFilled(1, 0)).toBeNull();
  });

  it("says why the number of places cannot go below the places already taken", () => {
    expect(tooFewPlaces(1)).toBe("1 student has already accepted a place. Enter 1 or more.");
    expect(tooFewPlaces(2)).toBe("2 students have already accepted a place. Enter 2 or more.");
  });

  it("sums up where the places stand before an offer is made", () => {
    expect(placesSummary(1, 0, 0)).toBe("1 place on this listing: none filled.");
    expect(placesSummary(3, 1, 0)).toBe("3 places on this listing: 1 filled.");
    expect(placesSummary(3, 1, 1)).toBe("3 places on this listing: 1 filled, 1 offer waiting for an answer.");
    expect(placesSummary(3, 0, 2)).toBe("3 places on this listing: none filled, 2 offers waiting for an answer.");
  });
});

describe("ids from the address or a form", () => {
  it("accepts an id shaped like one", () => {
    expect(isUuid("3f2c1a9e-8b7d-4c6f-a5e4-d3c2b1a09f8e")).toBe(true);
    expect(isUuid("3F2C1A9E-8B7D-4C6F-A5E4-D3C2B1A09F8E")).toBe(true);
  });

  it.each([
    "",
    "not-an-id",
    "3f2c1a9e8b7d4c6fa5e4d3c2b1a09f8e",
    "3f2c1a9e-8b7d-4c6f-a5e4-d3c2b1a09f8e ",
    "3f2c1a9e-8b7d-4c6f-a5e4-d3c2b1a09f8e' or 1=1 --",
    "3f2c1a9e-8b7d-4c6f-a5e4-d3c2b1a09f8g",
    null,
    undefined,
    42,
    ["3f2c1a9e-8b7d-4c6f-a5e4-d3c2b1a09f8e"],
  ])("refuses %j", (value) => {
    expect(isUuid(value)).toBe(false);
  });
});

describe("pages of a long list", () => {
  it("shows 25 to a page, counting rows from 0", () => {
    expect(pageOf(undefined, 60)).toEqual({ page: 1, pages: 3, from: 0, to: 24, total: 60 });
    expect(pageOf("2", 60)).toEqual({ page: 2, pages: 3, from: 25, to: 49, total: 60 });
    expect(pageOf("3", 60)).toEqual({ page: 3, pages: 3, from: 50, to: 74, total: 60 });
  });

  it("has one page when there is nothing, or exactly a page's worth", () => {
    expect(pageOf(undefined, 0)).toMatchObject({ page: 1, pages: 1, from: 0 });
    expect(pageOf(undefined, 25)).toMatchObject({ page: 1, pages: 1 });
    expect(pageOf(undefined, 26)).toMatchObject({ page: 1, pages: 2 });
  });

  it.each([["99"], ["0"], ["-4"], ["two"], ["1.5"], ["1e3"], [""], [["2", "3"]]])(
    "moves the page asked for by %j to a real page",
    (param) => {
      const paging = pageOf(param, 60);
      expect(paging.page).toBeGreaterThanOrEqual(1);
      expect(paging.page).toBeLessThanOrEqual(3);
      expect(paging.from).toBe((paging.page - 1) * 25);
    },
  );

  it("moves a page past the end to the last page", () => {
    expect(pageOf("99", 60).page).toBe(3);
    expect(pageOf("999999", 60).page).toBe(3);
  });

  it("can use another page size", () => {
    expect(pageOf("2", 25, 10)).toEqual({ page: 2, pages: 3, from: 10, to: 19, total: 25 });
  });
});

describe("the status tabs", () => {
  it("knows the four statuses and treats anything else as every listing", () => {
    expect(listingStatusFilter("draft")).toBe("draft");
    expect(listingStatusFilter("closed")).toBe("closed");
    expect(listingStatusFilter("all")).toBeUndefined();
    expect(listingStatusFilter("LIVE")).toBeUndefined();
    expect(listingStatusFilter(undefined)).toBeUndefined();
    expect(listingStatusFilter(["live", "draft"])).toBeUndefined();
  });
});

describe("addresses of the listing pages", () => {
  it("builds a query string from what is set, and escapes it", () => {
    expect(withQuery("/employer/listings", {})).toBe("/employer/listings");
    expect(withQuery("/employer/listings", { status: "live", page: 2, notice: undefined })).toBe("/employer/listings?status=live&page=2");
    expect(withQuery("/employer/listings", { notice: "a b&c" })).toBe("/employer/listings?notice=a+b%26c");
  });

  it("leaves page 1 out of the address", () => {
    expect(listingsLink()).toBe("/employer/listings");
    expect(listingsLink({ status: "draft", page: 1 })).toBe("/employer/listings?status=draft");
    expect(listingsLink({ status: "draft", page: 2 })).toBe("/employer/listings?status=draft&page=2");
    expect(listingsLink({ page: 3 })).toBe("/employer/listings?page=3");
  });

  it("names each page of one listing", () => {
    expect(listingLink("abc")).toBe("/employer/listings/abc");
    expect(listingLink("abc", "listing-saved")).toBe("/employer/listings/abc?notice=listing-saved");
    expect(editListingLink("abc")).toBe("/employer/listings/abc/edit");
    expect(closeListingLink("abc")).toBe("/employer/listings/abc/close");
    expect(deleteListingLink("abc")).toBe("/employer/listings/abc/delete");
  });
});
