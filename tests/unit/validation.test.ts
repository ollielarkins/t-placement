import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  emailField,
  fullNameField,
  isBlank,
  readableLength,
  newPasswordField,
  normalisePostcode,
  optionalText,
  optionalWebsite,
  postcodeField,
} from "@/lib/validation";

const firstMessage = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.success ? null : result.error?.issues[0]?.message;

// Shows as nothing on a page, and gets past JavaScript's trim(): a zero-width space, a
// no-break space, a byte order mark and a Hangul filler.
const INVISIBLE = "\u200b \u00a0\ufeff\u3164\u200b";

describe("text a person can read", () => {
  it.each([
    ["nothing", undefined],
    ["null", null],
    ["an empty answer", ""],
    ["spaces, tabs and line breaks", " \t\r\n "],
    ["a zero-width space", "\u200b"],
    ["a mix of invisible characters", INVISIBLE],
    ["a right-to-left mark and a word joiner", "\u200f\u2060"],
  ])("counts %s as blank, as the database does", (_what, value) => {
    expect(isBlank(value)).toBe(true);
  });

  it.each(["a", " a ", `${INVISIBLE}x`, "🔧", "٠", "名"])("counts %j as something to read", (value) => {
    expect(isBlank(value)).toBe(false);
  });

  it("asks for a full name when the name cannot be read", () => {
    expect(firstMessage(fullNameField.safeParse(INVISIBLE))).toBe("Enter your full name");
  });

  // What the second review got past the database's first list.
  it.each([
    ["three Braille pattern blanks", "\u2800\u2800\u2800"],
    ["a variation selector", "\ufe0f"],
    ["a tag space", "\u{e0020}"],
    ["a next-line character", "\u0085"],
  ])("counts %s as blank", (_what, value) => {
    expect(isBlank(value)).toBe(true);
  });

  it("counts the characters a person can read, with the spaces between words", () => {
    expect(readableLength("  two  words \n")).toBe(10);
    expect(readableLength(`${"a".repeat(49)}${"\u200b".repeat(10)}`)).toBe(49);
    expect(readableLength(`${"a".repeat(45)}${"\u00a0".repeat(10)}`)).toBe(45);
    expect(readableLength(`a${"\u00a0".repeat(3)}b`)).toBe(5);
    // An emoji is one character, as the database counts; its variation selector and the
    // tags of a flag are not counted.
    expect(readableLength("🔧")).toBe(1);
    expect(readableLength("\u2764\ufe0f")).toBe(1);
    expect(readableLength("\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f}")).toBe(1);
    expect(readableLength(null)).toBe(0);
  });
});

// The database's own rule, read from its migration. Every character is put through both, and
// each must be read, white space or invisible to the one exactly as to the other.
describe("what a person can read, compared with the database for every character", () => {
  const sql = readFileSync(
    fileURLToPath(new URL("../../supabase/migrations/20261204102600_blank_means_nothing_to_read.sql", import.meta.url)),
    "utf8",
  );
  const body = sql.slice(sql.indexOf("create function private.readable_length"));
  const classes = [...body.matchAll(/'(\^?)(\[[^\]]+\])\+/g)].map((match) => match[2] ?? "");
  // Postgres writes a character beyond the first 65,536 as \U0001d159; JavaScript as \u{1d159}.
  const asJavaScript = (pattern: string) =>
    new RegExp(`^${pattern.replace(/\\U([0-9a-fA-F]{8})/g, (_all, hex: string) => `\\u{${hex.replace(/^0+/, "")}}`)}$`, "u");

  it("finds the database's two lists", () => {
    expect(classes).toHaveLength(2);
  });

  it("agrees on every character", () => {
    const [invisible, space] = classes.map(asJavaScript);
    if (!invisible || !space) throw new Error("The database's lists were not found");
    const differences: string[] = [];
    for (let point = 1; point <= 0x10ffff; point += 1) {
      if (point >= 0xd800 && point <= 0xdfff) continue;
      const character = String.fromCodePoint(point);
      const database = invisible.test(character) ? "invisible" : space.test(character) ? "space" : "read";
      const app =
        readableLength(`a${character}a`) === 2 ? "invisible" : readableLength(character) === 0 ? "space" : "read";
      if (database !== app) differences.push(`U+${point.toString(16).padStart(4, "0")}: database ${database}, app ${app}`);
    }
    expect(differences.slice(0, 20)).toEqual([]);
  });
});

describe("email addresses", () => {
  it("accepts an ordinary address", () => {
    expect(emailField.parse("sam@example.test")).toBe("sam@example.test");
  });

  it("asks for an address when the answer is empty", () => {
    expect(firstMessage(emailField.safeParse(""))).toBe("Enter your email address");
  });

  it.each(["sam", "sam@", "@example.test", "sam example@example.test", "sam@example"])("refuses %j", (value) => {
    expect(firstMessage(emailField.safeParse(value))).toBe(
      "Enter an email address in the correct format, like name@example.com",
    );
  });

  it("refuses an address longer than email allows", () => {
    expect(firstMessage(emailField.safeParse(`${"a".repeat(250)}@example.test`))).toBe("Enter a shorter email address");
  });
});

describe("names and passwords", () => {
  it("needs a name", () => {
    expect(firstMessage(fullNameField.safeParse(""))).toBe("Enter your full name");
    expect(fullNameField.parse("Sam Tester")).toBe("Sam Tester");
  });

  it("needs at least 10 characters in a new password", () => {
    expect(firstMessage(newPasswordField.safeParse("123456789"))).toBe("Choose a password with at least 10 characters");
    expect(newPasswordField.parse("1234567890")).toBe("1234567890");
  });

  it("refuses a password longer than the 72 characters that are actually checked", () => {
    expect(newPasswordField.safeParse("a".repeat(72)).success).toBe(true);
    expect(firstMessage(newPasswordField.safeParse("a".repeat(73)))).toBe("Choose a password with 72 characters or fewer");
  });
});

describe("postcodes", () => {
  it.each([
    ["sw1a1aa", "SW1A 1AA"],
    ["  mk40 1ab ", "MK40 1AB"],
    ["M1 1AE", "M1 1AE"],
    ["b338th", "B33 8TH"],
    ["SG18   8RH", "SG18 8RH"],
  ])("tidies %j to %j", (typed, stored) => {
    expect(normalisePostcode(typed)).toBe(stored);
    expect(postcodeField.parse(typed)).toBe(stored);
  });

  it.each(["MK40", "12345", "not a postcode", "MK40 1ABC"])("refuses %j", (typed) => {
    expect(normalisePostcode(typed)).toBeNull();
    expect(firstMessage(postcodeField.safeParse(typed))).toBe("Enter a full UK postcode, like SG18 8RH");
  });

  it("asks for a postcode when the answer is empty", () => {
    expect(firstMessage(postcodeField.safeParse(""))).toBe("Enter a postcode");
  });
});

describe("optional answers", () => {
  const sector = optionalText(10, "Too long");

  it("stores an empty or missing answer as nothing", () => {
    expect(sector.parse("")).toBeNull();
    expect(sector.parse(undefined)).toBeNull();
  });

  it("keeps a real answer and limits its length", () => {
    expect(sector.parse("Retail")).toBe("Retail");
    expect(firstMessage(sector.safeParse("Engineering"))).toBe("Too long");
  });
});

describe("web addresses", () => {
  it("is optional", () => {
    expect(optionalWebsite.parse("")).toBeNull();
    expect(optionalWebsite.parse(undefined)).toBeNull();
  });

  it("adds https:// when it was left off", () => {
    expect(optionalWebsite.parse("www.example.co.uk")).toBe("https://www.example.co.uk/");
    expect(optionalWebsite.parse("http://example.co.uk/about")).toBe("http://example.co.uk/about");
  });

  it.each(["example", "javascript:alert(1)", "not a web address", "https://"])("refuses %j", (value) => {
    expect(firstMessage(optionalWebsite.safeParse(value))).toBe("Enter a web address, like www.example.co.uk");
  });
});
