import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { describe, it, expect, vi } from "vitest";
import type { Pool } from "pg";
import { realPilotFixture } from "../fixtures/real-pilot.js";
import { observedFixtureNow } from "../fixtures/observed-execution.js";
import {
  realPilotConfiguration,
  parseRealPilotFile,
  readRealPilotFile,
  assertRealPilotConfiguration,
  realPilotCapabilitiesRevision
} from "../../apps/api/security/real-pilot-configuration.js";
import {
  createRealPilotAuthorization,
  assertRealPilotReady,
  createRealPilotApiOperationControl
} from "../../apps/api/security/real-pilot-authorization.js";
import { createSyntheticObservedConsumption } from "../../apps/api/security/observed-consumption.js";

describe("Spec 088 — configuração e admissão real preparadas", () => {
  it("AC-8801/02: entrada privada completa congela coorte sem ler env file ou abrir rede", () => {
    const f = realPilotFixture();
    const parsed = parseRealPilotFile(
      JSON.stringify(f.file),
      f.environment,
      () => observedFixtureNow
    );
    expect(parsed.configuration.capabilities.allowedUserIds).toHaveLength(2);
    expect(Object.isFrozen(parsed.configuration.capabilities.ocr)).toBe(true);
    (f.capabilities.allowedUserIds as string[]).push("44444444-4444-4444-8444-444444444444");
    expect(parsed.configuration.capabilities.allowedUserIds).toHaveLength(2);
    const directory = mkdtempSync(join(tmpdir(), "alvitra-real-config-"));
    try {
      const file = join(directory, "configuration.json");
      writeFileSync(
        file,
        JSON.stringify(
          parsed.configuration
            ? {
                ...f.file,
                capabilities: parsed.configuration.capabilities,
                observedExecution: parsed.configuration.input,
                executionPolicy: parsed.configuration.observed.execution.policy
              }
            : {}
        )
      );
      expect(
        readRealPilotFile(file, f.environment, () => observedFixtureNow).configuration.capabilities
          .allowedUserIds
      ).toHaveLength(2);
      expect(() => readRealPilotFile("relative.json", f.environment)).toThrow();
      expect(() => readRealPilotFile(directory, f.environment)).toThrow();
      expect(() => readRealPilotFile(join(directory, "missing"), f.environment)).toThrow();
      writeFileSync(file, "x".repeat(131073));
      expect(() => readRealPilotFile(file, f.environment)).toThrow();
      const link = join(directory, "link.json");
      try {
        symlinkSync(file, link);
      } catch {
        return;
      }
      expect(() => readRealPilotFile(link, f.environment)).toThrow();
    } finally {
      expect(resolve(dirname(directory))).toBe(resolve(tmpdir()));
      expect(basename(directory)).toMatch(/^alvitra-real-config-/u);
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it.each([
    "extra",
    "version",
    "hash",
    "one-user",
    "admin-user",
    "ocr-model",
    "ocr-pages",
    "ocr-bytes",
    "ocr-tokens",
    "quote",
    "quote-long",
    "authoring-model",
    "cost",
    "window",
    "parent"
  ])("AC-8801/02: %s nega antes de I/O", (kind) => {
    const f = realPilotFixture();
    const c = structuredClone(f.capabilities);
    if (kind === "extra") Object.assign(c, { wildcard: true });
    if (kind === "version") Object.assign(c, { version: 2 });
    if (kind === "hash") Object.assign(c, { revision: "a".repeat(64) });
    if (kind === "one-user") (c.allowedUserIds as string[]).pop();
    if (kind === "admin-user") Object.assign(c, { supportRecipientIds: [c.allowedUserIds[0]] });
    if (kind === "ocr-model") Object.assign(c.ocr, { model: "other" });
    if (kind === "ocr-pages") Object.assign(c.ocr, { maximumPages: 11 });
    if (kind === "ocr-bytes") Object.assign(c.ocr, { maximumInputBytes: 0 });
    if (kind === "ocr-tokens") Object.assign(c.ocr, { maximumOutputTokens: 16001 });
    if (kind === "quote") Object.assign(c.ocr, { estimateReference: "pending" });
    if (kind === "quote-long") Object.assign(c.ocr, { estimateReference: "x".repeat(101) });
    if (kind === "authoring-model") Object.assign(c.authoring, { model: "other" });
    if (kind === "cost") Object.assign(c.authoring, { writeMaximumCostMicrounits: 0 });
    if (kind === "window") Object.assign(c, { expiresAt: "2027-01-01T00:00:00.000Z" });
    if (kind === "parent") Object.assign(c, { executionPolicyRevision: "a".repeat(64) });
    if (kind !== "hash") {
      const { revision: _old, ...definition } = c;
      void _old;
      Object.assign(c, { revision: realPilotCapabilitiesRevision(definition) });
    }
    expect(() =>
      realPilotConfiguration(f.environment, f.input, c, () => observedFixtureNow)
    ).toThrow();
  });
  it("AC-8801: forma, placeholders, filhos sintéticos, injeção falsa e manifesto divergente negam", () => {
    const f = realPilotFixture();
    for (const raw of [
      "null",
      "{}",
      "[]",
      "bad",
      " ".repeat(131073),
      JSON.stringify({ ...f.file, extra: true }),
      JSON.stringify({ ...f.file, version: 2 })
    ])
      expect(() => parseRealPilotFile(raw, f.environment)).toThrow();
    expect(() => assertRealPilotConfiguration(structuredClone(f.configuration))).toThrow();
    expect(() =>
      parseRealPilotFile(
        JSON.stringify(f.file),
        { ...f.environment, ALVITRA_PERSISTENT_EXECUTION_POLICY: "{}" },
        () => observedFixtureNow
      )
    ).toThrow();
    for (const field of [
      "ALVITRA_HOSTED_DOCUMENT_POLICY",
      "ALVITRA_HOSTED_AUTHORING_POLICY",
      "DOCUMENT_WORKER_IN_API",
      "ALVITRA_DEMO_WEB_SEARCH_ENABLED"
    ])
      expect(() =>
        realPilotConfiguration(
          { ...f.environment, [field]: "true" },
          f.input,
          f.capabilities,
          () => observedFixtureNow
        )
      ).toThrow();
    expect(() =>
      realPilotConfiguration(f.environment, f.input, f.capabilities, () =>
        Date.parse(f.capabilities.expiresAt)
      )
    ).toThrow();
    expect(
      parseRealPilotFile(
        JSON.stringify(f.file),
        { ...f.environment, ALVITRA_PERSISTENT_EXECUTION_POLICY: undefined },
        () => observedFixtureNow
      ).configuration
    ).toBeDefined();
  });
  it("AC-8803: consulta somente leitura, ambos snapshots e recusa indisponibilidade/expiração", async () => {
    const f = realPilotFixture();
    let allowed = true;
    let time = observedFixtureNow;
    let fail = "";
    const client = {
      query: vi.fn(async (sql: string) => {
        if (fail && sql.includes(fail)) throw Error("PRIVATE");
        return { rows: sql.includes("AS allowed") ? [{ allowed }] : [] };
      }),
      release: vi.fn()
    };
    const pool = { connect: vi.fn(async () => client) } as unknown as Pick<Pool, "connect">;
    const auth = createRealPilotAuthorization({
      pool,
      configuration: f.configuration,
      now: () => time
    });
    expect(await auth.current()).toBe(true);
    await assertRealPilotReady({ pool, configuration: f.configuration, now: () => time });
    expect(client.query.mock.calls.map(([sql]) => sql)).toContain("BEGIN READ ONLY");
    allowed = false;
    expect(await auth.current()).toBe(false);
    await expect(
      assertRealPilotReady({ pool, configuration: f.configuration, now: () => time })
    ).rejects.toThrow("destino");
    allowed = true;
    fail = "COMMIT";
    expect(await auth.current()).toBe(false);
    expect(client.release).toHaveBeenCalled();
    fail = "";
    time = Date.parse(f.capabilities.expiresAt);
    expect(await auth.current()).toBe(false);
  });
  it("AC-8803: política revogada durante claim bloqueia efeito, conserva unknown e não reenvia", async () => {
    const f = realPilotFixture();
    let allowed = true;
    const client = {
      query: async (sql: string) => ({ rows: sql.includes("AS allowed") ? [{ allowed }] : [] }),
      release: () => {}
    };
    const pool = { connect: async () => client } as unknown as Pick<Pool, "connect">;
    const ledger = createSyntheticObservedConsumption({
      confirmation: "synthetic-only",
      policy: f.input.consumptionPolicy,
      authorizeOperation: async () => true,
      now: () => new Date(observedFixtureNow)
    });
    const control = createRealPilotApiOperationControl({
      pool,
      configuration: f.configuration,
      now: () => observedFixtureNow,
      store: {
        mutate: async (...args) => {
          const saved = await ledger.ports.operationStore.mutate(...args);
          if (args[0] === "start") allowed = false;
          return saved;
        }
      }
    });
    const effect = vi.fn(async () => "FICTICIO");
    await expect(control.execute(f.operation, effect)).rejects.toBeDefined();
    expect(effect).not.toHaveBeenCalled();
    expect((await ledger.snapshot()).operations[0]?.state).toBe("unknown");
    allowed = true;
    await expect(control.execute(f.operation, effect)).rejects.toBeDefined();
    expect(effect).not.toHaveBeenCalled();
    expect(
      await control.authorizeReplay!(control.replayProof!(f.operation), async () => false)
    ).toBe(false);
  });
});
