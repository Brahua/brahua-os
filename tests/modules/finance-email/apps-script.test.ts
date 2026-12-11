// E4 of `finance-email`: the reference Apps Script lives outside the app (in the owner's Google
// account), so nothing would notice if it drifted from the endpoint. This pins what it must share
// with the code, and that it carries no secret.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  MAX_EMAIL_TEXT_LENGTH,
  MAX_INGEST_BODY_BYTES,
  MAX_MESSAGES_PER_BATCH,
} from "@/modules/finance/email/constants";
import { parseEmail } from "@/modules/finance/email/parsers";
import { mail, SUBJECTS, YAPE_PAYMENT } from "./fixtures";

const SCRIPT = readFileSync(path.join(process.cwd(), "docs/finance-email-apps-script.js"), "utf8");
const number = (name: string) => Number(new RegExp(`var ${name} = (\\d+)`).exec(SCRIPT)?.[1]);

describe("docs/finance-email-apps-script.js", () => {
  test("its limits fit what the endpoint accepts", () => {
    expect(number("BATCH_SIZE")).toBeLessThanOrEqual(MAX_MESSAGES_PER_BATCH);
    expect(number("TEXT_LIMIT")).toBe(MAX_EMAIL_TEXT_LENGTH);
    // A full batch of full texts (escaped, worst case twice the size) stays under the body limit.
    expect(number("BATCH_SIZE") * number("TEXT_LIMIT") * 2).toBeLessThan(MAX_INGEST_BODY_BYTES);
  });

  test("it searches exactly the senders the app reads", () => {
    const senders = [...SCRIPT.matchAll(/'([^']+@[^']+)'/g)].map((m) => m[1]);
    expect(senders.sort()).toEqual(
      [
        "notificaciones@notificacionesbcp.com.pe",
        "procesos@bbva.com.pe",
        "notificaciones@yape.pe",
      ].sort(),
    );
    // Each is recognised by the app for at least one of its subjects.
    const known = [
      ["notificaciones@notificacionesbcp.com.pe", SUBJECTS.bcpTransfer],
      ["procesos@bbva.com.pe", SUBJECTS.bbvaInterbank],
      ["notificaciones@yape.pe", SUBJECTS.yape],
    ];
    for (const [from, subject] of known) {
      const outcome = parseEmail({ ...mail("yape", subject, YAPE_PAYMENT()), from });
      expect(outcome.type, from).not.toBe("unknown");
    }
  });

  test("it sends the shape the endpoint validates, with the Bearer secret", () => {
    for (const field of ["id:", "from:", "subject:", "receivedAt:", "text:", "auth:"]) {
      expect(SCRIPT).toContain(field);
    }
    expect(SCRIPT).toContain("'Bearer ' + secret");
    expect(SCRIPT).toContain("/api/finance/email-ingest");
    for (const verdict of ["'pass'", "'fail'", "'none'"]) expect(SCRIPT).toContain(verdict);
  });

  test("it carries no secret: the URL and the secret come from the script properties", () => {
    expect(SCRIPT).toMatch(/getProperty\('FINANCE_EMAIL_SECRET'\)/);
    expect(SCRIPT).not.toMatch(/Bearer [A-Za-z0-9_-]{16,}/);
    expect(SCRIPT).not.toMatch(/FINANCE_EMAIL_SECRET'?\s*[:=]\s*['"][^'"]{8,}/);
  });

  describe("run()", () => {
    const MIN = 60_000;
    type Mail = { id: string; at: number };

    // Runs the real script against fake Gmail, script properties and UrlFetchApp.
    function harness(start: number) {
      let now = start;
      let inbox: Mail[] = [];
      const props = new Map<string, string>([
        ["FINANCE_EMAIL_URL", "https://example.test/api/finance/email-ingest"],
        ["FINANCE_EMAIL_SECRET", "test-secret"],
      ]);
      const posts: string[][] = [];
      const message = (m: Mail) => ({
        getId: () => m.id,
        getDate: () => new Date(m.at),
        getFrom: () => "Yape <notificaciones@yape.pe>",
        getSubject: () => SUBJECTS.yape,
        getPlainBody: () => "texto",
        getHeader: () => "dmarc=pass",
      });
      const globals = {
        PropertiesService: {
          getScriptProperties: () => ({
            getProperty: (k: string) => props.get(k) ?? null,
            setProperty: (k: string, v: string) => props.set(k, v),
            deleteProperty: (k: string) => props.delete(k),
          }),
        },
        GmailApp: {
          search: (query: string) => {
            const after = Number(/after:(\d+)/.exec(query)?.[1]) * 1000;
            return inbox
              .filter((m) => m.at >= after)
              .map((m) => ({ getMessages: () => [message(m)] }));
          },
        },
        UrlFetchApp: {
          fetch: (_url: string, options: { payload: string }) => {
            const body = JSON.parse(options.payload) as { messages: { id: string }[] };
            posts.push(body.messages.map((m) => m.id));
            return { getResponseCode: () => 200 };
          },
        },
        ScriptApp: {},
        console: { warn: vi.fn() },
      };
      const names = Object.keys(globals);
      const { run } = new Function(...names, `${SCRIPT}\nreturn { run };`)(
        ...Object.values(globals),
      ) as { run: () => void };
      vi.spyOn(Date, "now").mockImplementation(() => now);
      props.set("LAST_SENT_MS", String(start - 60 * MIN));
      return {
        posts,
        receive: (mail: Mail) => (inbox = [...inbox, mail]),
        tick: () => {
          now += 5 * MIN;
          run();
        },
        now: () => now,
      };
    }

    test("after sending a message it stays quiet while nothing new arrives", () => {
      const h = harness(Date.UTC(2026, 11, 11, 18));
      h.receive({ id: "a", at: h.now() });
      h.tick();
      expect(h.posts).toEqual([["a"]]);
      // Before the fix "a" stayed inside the 10-minute overlap and was posted on every run.
      for (let i = 0; i < 12; i++) h.tick();
      expect(h.posts).toEqual([["a"]]);
      vi.restoreAllMocks();
    });

    test("it sends a new message, and a late one dated inside the overlap, once each", () => {
      const h = harness(Date.UTC(2026, 11, 11, 18));
      h.receive({ id: "a", at: h.now() });
      h.tick();
      h.receive({ id: "b", at: h.now() });
      h.tick();
      // Arrives late, dated before "b" (the last sent) but inside the overlap window.
      h.receive({ id: "late", at: h.now() - 7 * MIN });
      h.tick();
      h.tick();
      expect(h.posts).toEqual([["a"], ["b"], ["late"]]);
      vi.restoreAllMocks();
    });
  });
});
