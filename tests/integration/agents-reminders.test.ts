// @vitest-environment node
// A5 (part B) of `agents`: the reminder of a new proposal against Postgres, through the real engine.
// One delivery per proposal and channel (two ticks at once send one, with a positive control: a
// second proposal does go out), nothing for one decided, withdrawn or deleted before the notice,
// the quiet hours (one left at 23:59 goes out at 07:00) and the owner's switch. Channels are
// recording fakes: what is under test is what the source says and when.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ensureReminderSources, SOURCES } from "@/lib/reminder-sources";
import { agentProposals } from "@/modules/agents/db/schema";
import { agentsReminderSource } from "@/modules/agents/reminders-source";
import type { ChannelSendResult, ReminderChannel } from "@/modules/reminders/contracts";
import {
  pushSubscriptions,
  reminderDeliveries,
  reminderSettings,
} from "@/modules/reminders/db/schema";
import { runTick } from "@/modules/reminders/engine";
import { getSettings } from "@/modules/reminders/settings";
import { limaInstant } from "@/modules/reminders/slots";
import { testDb } from "./test-db";

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => testDb,
}));

const AFTERNOON = limaInstant("2026-12-21", "15:30");

beforeEach(async () => {
  ensureReminderSources();
  await getSettings(testDb);
  await setSettings({ telegramChatId: 5_000_000_042, linkedAt: new Date("2026-12-01T12:00:00Z") });
});

const setSettings = (values: Partial<typeof reminderSettings.$inferInsert>) =>
  testDb.update(reminderSettings).set(values).where(eq(reminderSettings.id, true));

async function proposal(values: Partial<typeof agentProposals.$inferInsert> = {}) {
  const [row] = await testDb
    .insert(agentProposals)
    .values({
      agentClientId: "https://agents.example/client.json",
      agent: "lab",
      title: "Pausar pet-care",
      body: "contexto",
      recommendation: "hacerlo",
      createdAt: limaInstant("2026-12-21", "15:10"),
      ...values,
    })
    .returning({ id: agentProposals.id });
  return row.id;
}

function recordingChannel(id: "telegram" | "push", delayMs = 0) {
  const sent: { text: string; dedupeKey: string }[] = [];
  const channel: ReminderChannel = {
    id,
    send: async (message): Promise<ChannelSendResult> => {
      sent.push({ text: message.text, dedupeKey: message.dedupeKey });
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return { ok: true, messageId: sent.length };
    },
  };
  return { channel, sent };
}

const tick = (now: Date, channels: Partial<Record<"telegram" | "push", ReminderChannel>>) =>
  runTick({ db: testDb, now, sources: [agentsReminderSource], channelsFor: () => channels });

const deliveries = () =>
  testDb.select().from(reminderDeliveries).orderBy(reminderDeliveries.channel);

test("the composition root registers the source", () => {
  expect(SOURCES).toContain(agentsReminderSource);
});

describe("one notice per proposal and channel", () => {
  test("two ticks at once send one; a second proposal (control) does go out", async () => {
    const first = await proposal();
    const { channel, sent } = recordingChannel("telegram", 150);
    const [a, b] = await Promise.all([
      tick(AFTERNOON, { telegram: channel }),
      tick(AFTERNOON, { telegram: channel }),
    ]);
    expect(a.sent + b.sent).toBe(1);
    expect(sent).toEqual([
      { text: "Lab dejó una propuesta: Pausar pet-care", dedupeKey: `agent_proposal:${first}` },
    ]);

    // A later tick says nothing more about it; a new proposal is a new notice.
    const second = await proposal({ agent: "music", title: "Cambiar el plan" });
    await tick(limaInstant("2026-12-21", "16:00"), { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([
      `agent_proposal:${first}`,
      `agent_proposal:${second}`,
    ]);
    expect(sent[1].text).toBe("Music dejó una propuesta: Cambiar el plan");
  });

  test("with both channels, one delivery on each", async () => {
    const id = await proposal();
    await setSettings({ deliveryChannel: "both" });
    await testDb
      .insert(pushSubscriptions)
      .values({ endpoint: "https://push.example.test/live", p256dh: "k", auth: "a" });
    const telegram = recordingChannel("telegram");
    const push = recordingChannel("push");
    const channels = { telegram: telegram.channel, push: push.channel };
    await tick(AFTERNOON, channels);
    await tick(limaInstant("2026-12-21", "16:00"), channels);
    expect(telegram.sent).toHaveLength(1);
    expect(push.sent).toHaveLength(1);
    expect((await deliveries()).map((row) => [row.channel, row.dedupeKey, row.status])).toEqual([
      ["push", `agent_proposal:${id}`, "sent"],
      ["telegram", `agent_proposal:${id}`, "sent"],
    ]);
  });
});

describe("what never reminds", () => {
  test("decided, withdrawn or deleted before the tick: nothing (a pending one is the control)", async () => {
    await proposal({ status: "approved", decidedAt: new Date() });
    await proposal({ status: "rejected", decidedAt: new Date() });
    await proposal({ status: "withdrawn" });
    await proposal({ deletedAt: new Date() });
    const pending = await proposal({ title: "Sigue pendiente" });
    const { channel, sent } = recordingChannel("telegram");
    await tick(AFTERNOON, { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([`agent_proposal:${pending}`]);
  });

  test("withdrawn between the candidate and the send: the claim is kept but nothing goes out", async () => {
    const id = await proposal();
    const { channel, sent } = recordingChannel("telegram");
    // The source reads the candidates, then the agent withdraws before `build`.
    const withdrawing = {
      ...agentsReminderSource,
      async candidates(context: Parameters<typeof agentsReminderSource.candidates>[0]) {
        const candidates = await agentsReminderSource.candidates(context);
        await testDb
          .update(agentProposals)
          .set({ status: "withdrawn" })
          .where(eq(agentProposals.id, id));
        return candidates;
      },
    };
    await runTick({
      db: testDb,
      now: AFTERNOON,
      sources: [withdrawing],
      channelsFor: () => ({ telegram: channel }),
    });
    expect(sent).toEqual([]);
    const [row] = await deliveries();
    expect([row.status, row.errorCode]).toEqual(["skipped", "empty"]);
  });

  test("the owner's switch off: nothing", async () => {
    await proposal();
    await setSettings({ agentProposalsEnabled: false });
    const { channel, sent } = recordingChannel("telegram");
    await tick(AFTERNOON, { telegram: channel });
    expect(sent).toEqual([]);
  });
});

describe("quiet hours (22:00–07:00 Lima)", () => {
  test("left at 23:59: nothing at 00:30, sent at 07:00 the next day, once", async () => {
    const id = await proposal({ createdAt: limaInstant("2026-12-21", "23:59") });
    const { channel, sent } = recordingChannel("telegram");
    await tick(limaInstant("2026-12-22", "00:30"), { telegram: channel });
    expect(sent).toEqual([]);
    expect(await deliveries()).toEqual([]);
    await tick(limaInstant("2026-12-22", "07:00"), { telegram: channel });
    await tick(limaInstant("2026-12-22", "07:30"), { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([`agent_proposal:${id}`]);
  });

  test("missed by every daytime tick (08:00, none until 10:30): sent at 07:10 the next day, once", async () => {
    const id = await proposal({ createdAt: limaInstant("2026-12-21", "08:00") });
    const { channel, sent } = recordingChannel("telegram");
    await tick(limaInstant("2026-12-21", "10:30"), { telegram: channel });
    expect(sent).toEqual([]);
    await tick(limaInstant("2026-12-22", "07:10"), { telegram: channel });
    await tick(limaInstant("2026-12-22", "07:40"), { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([`agent_proposal:${id}`]);
  });

  test("a clear error at 21:30 is retried at 07:00 under the same key and row, then not again", async () => {
    const id = await proposal({ createdAt: limaInstant("2026-12-21", "21:20") });
    const failing: ReminderChannel = {
      id: "telegram",
      send: async () => ({ ok: false, code: "telegram_server" }),
    };
    await tick(limaInstant("2026-12-21", "21:30"), { telegram: failing });
    const { channel, sent } = recordingChannel("telegram");
    await tick(limaInstant("2026-12-22", "07:00"), { telegram: channel });
    await tick(limaInstant("2026-12-22", "07:30"), { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([`agent_proposal:${id}`]);
    const rows = await deliveries();
    expect(rows.map((row) => [row.status, row.attempts])).toEqual([["sent", 2]]);
    // The row keeps the first attempt's time: the claim matches key and channel only.
    expect(rows[0].scheduledFor).toEqual(limaInstant("2026-12-21", "21:20"));
  });

  test("sent at 21:30 before the quiet hours: the next morning does not repeat it", async () => {
    const id = await proposal({ createdAt: limaInstant("2026-12-21", "21:20") });
    const { channel, sent } = recordingChannel("telegram");
    await tick(limaInstant("2026-12-21", "21:30"), { telegram: channel });
    await tick(limaInstant("2026-12-22", "07:00"), { telegram: channel });
    expect(sent.map((message) => message.dedupeKey)).toEqual([`agent_proposal:${id}`]);
  });
});
