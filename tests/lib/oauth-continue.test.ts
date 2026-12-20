// @vitest-environment node
import { describe, expect, test } from "vitest";
import { oauthContinueUrl, oauthResultUrl } from "@/lib/oauth-continue";

describe("oauthContinueUrl (sign-in that came from an agent's OAuth flow)", () => {
  test("follows the redirect the server answered after sign-in", () => {
    expect(oauthContinueUrl({ redirect: true, url: "/consent?client_id=x&sig=y" })).toBe(
      "/consent?client_id=x&sig=y",
    );
    // Already consented: straight back to the agent's loopback callback.
    expect(
      oauthContinueUrl({ redirect: true, url: "http://localhost:33418/callback?code=c&state=s" }),
    ).toBe("http://localhost:33418/callback?code=c&state=s");
  });

  test("a normal sign-in (no OAuth flow) has nothing to follow", () => {
    expect(oauthContinueUrl({ token: "t", user: {} })).toBeNull();
    expect(oauthContinueUrl({ redirect: false, url: "/consent" })).toBeNull();
    expect(oauthContinueUrl(null)).toBeNull();
    expect(oauthContinueUrl(undefined)).toBeNull();
  });

  test("never follows a non-http(s) URL", () => {
    expect(oauthContinueUrl({ redirect: true, url: "javascript:alert(1)" })).toBeNull();
    expect(oauthContinueUrl({ redirect: true, url: "data:text/html,x" })).toBeNull();
    expect(oauthContinueUrl({ redirect: true, url: 42 })).toBeNull();
  });
});

describe("oauthResultUrl (answer of the consent endpoint)", () => {
  test("returns the agent's callback whether the owner allowed or cancelled", () => {
    expect(oauthResultUrl({ url: "http://localhost:33418/callback?code=c" })).toBe(
      "http://localhost:33418/callback?code=c",
    );
    expect(
      oauthResultUrl({ redirect: true, url: "http://localhost:1/cb?error=access_denied" }),
    ).toBe("http://localhost:1/cb?error=access_denied");
  });

  test("rejects anything that is not http(s) or a local path", () => {
    expect(oauthResultUrl({ url: "javascript:alert(1)" })).toBeNull();
    expect(oauthResultUrl({ url: "//evil.example/x" })).toBeNull();
    expect(oauthResultUrl({})).toBeNull();
  });

  test("plain http only for a loopback callback", () => {
    expect(oauthResultUrl({ url: "http://127.0.0.1:9/cb" })).toBe("http://127.0.0.1:9/cb");
    expect(oauthResultUrl({ url: "http://[::1]:9/cb" })).toBe("http://[::1]:9/cb");
    expect(oauthResultUrl({ url: "http://evil.example/cb" })).toBeNull();
    expect(oauthResultUrl({ url: "https://evil.example/cb" })).toBe("https://evil.example/cb");
  });
});
