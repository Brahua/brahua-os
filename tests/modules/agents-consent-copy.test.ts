// @vitest-environment node
import { describe, expect, test } from "vitest";
import { AGENT_SCOPES, OAUTH_SCOPES, mcpResource } from "@/lib/agents-oauth";
import { consentScopeLines, scopeLabel } from "@/modules/agents/agents-copy";

describe("agents OAuth constants", () => {
  test("the MCP resource is the /api/mcp URL of the given origin", () => {
    expect(mcpResource("https://os.brahua.com")).toBe("https://os.brahua.com/api/mcp");
    expect(mcpResource("http://localhost:3000")).toBe("http://localhost:3000/api/mcp");
  });

  test("no scope reaches finance (decisión del owner)", () => {
    for (const scope of OAUTH_SCOPES) expect(scope).not.toMatch(/financ/i);
  });
});

describe("consent copy", () => {
  test("every agent scope has a Spanish label", () => {
    for (const scope of AGENT_SCOPES) {
      expect(scopeLabel(scope)).toMatch(/\S/);
      expect(scopeLabel(scope)).not.toBe(scope);
    }
  });

  test("the reading scope names every module it covers and says finance is excluded", () => {
    const label = scopeLabel("brahua:read");
    for (const word of [
      "proyectos",
      "tareas",
      "metas",
      "aprendizaje",
      "notas",
      "hábitos",
      "salud",
      "hogar",
    ]) {
      expect(label).toContain(word);
    }
    expect(label).toMatch(/finanzas no/i);
  });

  test("lines follow the requested order, skip identity scopes and keep unknown ones visible", () => {
    expect(
      consentScopeLines(["openid", "brahua:proposals.write", "offline_access", "brahua:read"]),
    ).toEqual([
      scopeLabel("brahua:proposals.write"),
      expect.stringContaining("Seguir conectado"),
      scopeLabel("brahua:read"),
    ]);
    // A scope this version does not know is shown as is, never hidden.
    expect(consentScopeLines(["brahua:something"])).toEqual([
      "Permiso desconocido: brahua:something",
    ]);
  });
});
