import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/lib/content-security-policy";

const directives = (policy: string) =>
  new Map(
    policy.split("; ").map((directive) => {
      const [name, ...values] = directive.split(" ");
      return [name, values.join(" ")] as const;
    }),
  );

describe("the security policy for our own pages", () => {
  const live = directives(contentSecurityPolicy("abc123", { development: false, https: true }));
  const builtOnHttp = directives(contentSecurityPolicy("abc123", { development: false, https: false }));
  const development = directives(contentSecurityPolicy("abc123", { development: true, https: false }));

  it("lets only our own scripts and styles run on the built site, by their one-time code", () => {
    for (const policy of [live, builtOnHttp]) {
      expect(policy.get("script-src")).toBe("'self' 'nonce-abc123' 'strict-dynamic'");
      expect(policy.get("style-src")).toBe("'self' 'nonce-abc123'");
    }
  });

  it("never allows inline styles or eval outside the development server", () => {
    for (const policy of [live, builtOnHttp]) {
      expect([...policy.values()].join(" ")).not.toMatch(/unsafe-inline|unsafe-eval/);
    }
    expect(development.get("script-src")).toContain("'unsafe-eval'");
    expect(development.get("style-src")).toBe("'self' 'unsafe-inline'");
  });

  it("keeps everything else to our own address, whichever way it is run", () => {
    for (const policy of [live, builtOnHttp, development]) {
      expect(policy.get("default-src")).toBe("'self'");
      expect(policy.get("img-src")).toBe("'self' blob: data:");
      expect(policy.get("font-src")).toBe("'self'");
      expect(policy.get("connect-src")).toBe("'self'");
      expect(policy.get("object-src")).toBe("'none'");
      expect(policy.get("base-uri")).toBe("'self'");
      expect(policy.get("form-action")).toBe("'self'");
      expect(policy.get("frame-ancestors")).toBe("'none'");
    }
  });

  it("asks the browser to upgrade plain-http requests on an https site, and only there", () => {
    expect(live.has("upgrade-insecure-requests")).toBe(true);
    expect(builtOnHttp.has("upgrade-insecure-requests")).toBe(false);
    expect(development.has("upgrade-insecure-requests")).toBe(false);
  });
});
