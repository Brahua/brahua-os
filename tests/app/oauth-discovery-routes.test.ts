// @vitest-environment node
// The /.well-known routes (SPEC-agents, A2) exist and hand the request to Better Auth as is: MCP
// clients find the authorization server through them, so a missing file breaks connecting.
import { describe, expect, test, vi } from "vitest";
import * as asNested from "@/app/.well-known/oauth-authorization-server/[...path]/route";
import * as prRoot from "@/app/.well-known/oauth-protected-resource/route";
import * as prNested from "@/app/.well-known/oauth-protected-resource/[...path]/route";

const handler = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getAuth: () => ({ handler }) }));

describe("OAuth discovery routes", () => {
  test.each([
    ["/.well-known/oauth-authorization-server/api/auth", asNested],
    ["/.well-known/oauth-protected-resource", prRoot],
    ["/.well-known/oauth-protected-resource/api/mcp", prNested],
  ])("%s forwards GET to the auth handler", async (path, route) => {
    const response = new Response("{}");
    handler.mockResolvedValueOnce(response);
    const request = new Request(`https://os.brahua.com${path}`);

    expect(await route.GET(request)).toBe(response);
    expect(handler).toHaveBeenLastCalledWith(request);
    // Only GET: the documents are read-only.
    expect(Object.keys(route)).toEqual(["GET"]);
  });
});
