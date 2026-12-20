// @vitest-environment node
import { describe, expect, test } from "vitest";
import { AGENT_CLIENT_IDS, CLAUDE_CODE_CLIENT_ID, isAgentClientAllowed } from "@/lib/agents-oauth";

describe("isAgentClientAllowed (which agents may identify themselves, M1)", () => {
  const allowed = ["https://agents.example/lab/client.json"];

  test("exactly an allowed client_id", () => {
    expect(isAgentClientAllowed("https://agents.example/lab/client.json", allowed)).toBe(true);
  });

  test("anything else is refused before it is fetched", () => {
    for (const url of [
      "https://agents.example/lab/client.json?x=1",
      "https://agents.example/lab/other.json",
      "https://agents.example/lab/client.json/",
      "http://agents.example/lab/client.json",
      "https://evil.example/client.json",
      "not a url",
    ]) {
      expect(isAgentClientAllowed(url, allowed), url).toBe(false);
    }
  });

  test("production allows only Claude Code's document", () => {
    expect(AGENT_CLIENT_IDS).toEqual([CLAUDE_CODE_CLIENT_ID]);
    expect(CLAUDE_CODE_CLIENT_ID).toBe("https://claude.ai/oauth/claude-code-client-metadata");
    expect(isAgentClientAllowed(CLAUDE_CODE_CLIENT_ID, AGENT_CLIENT_IDS)).toBe(true);
    expect(isAgentClientAllowed("https://claude.ai/oauth/other", AGENT_CLIENT_IDS)).toBe(false);
  });
});
