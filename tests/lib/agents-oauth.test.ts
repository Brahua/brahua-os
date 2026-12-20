// @vitest-environment node
import { describe, expect, test } from "vitest";
import { AGENT_CLIENT_HOSTS, isAgentClientAllowed } from "@/lib/agents-oauth";

describe("isAgentClientAllowed (which agents may identify themselves, M1)", () => {
  const hosts = ["agents.example"];

  test("an HTTPS client_id on an allowed host", () => {
    expect(isAgentClientAllowed("https://agents.example/lab/client.json", hosts)).toBe(true);
    expect(isAgentClientAllowed("https://AGENTS.example/x.json", hosts)).toBe(true);
  });

  test("anything else is refused before it is fetched", () => {
    for (const url of [
      "https://evil.example/client.json",
      "https://sub.agents.example/client.json",
      "https://agents.example.evil.example/c.json",
      "http://agents.example/client.json",
      "not a url",
    ]) {
      expect(isAgentClientAllowed(url, hosts), url).toBe(false);
    }
  });

  test("production allows no host until A3 confirms Claude Code's", () => {
    expect(AGENT_CLIENT_HOSTS).toEqual([]);
    expect(isAgentClientAllowed("https://agents.example/c.json", AGENT_CLIENT_HOSTS)).toBe(false);
  });
});
