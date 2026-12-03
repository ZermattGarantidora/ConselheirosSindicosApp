import { readFile, mkdtemp, writeFile, rm, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  prepareBackupExecution,
  runSyntheticBackupCycle,
  type SyntheticBackupCycleAdapters
} from "../../apps/api/operations/backup-execution.js";
import {
  backupFileSha256,
  createBackupRecoveryKeys,
  decryptBackupFile,
  encryptBackupFile
} from "../../apps/api/operations/backup-archive.js";
import {
  runBackupPreparation,
  backupPreparationResult
} from "../../scripts/pilot-backup-preparation.js";

const sha = "a".repeat(64);
const snapshotAt = "2026-12-03T12:00:00.000Z";
const directories: string[] = [];
const preparation = JSON.parse(
  await readFile(resolve("infrastructure/pilot/backup-preparation.2026-12-02.json"), "utf8")
) as Record<string, unknown>;
const reviewFields = [
  "sourceProjectReview",
  "destinationFolderReview",
  "executorReview",
  "credentialReview",
  "keyCustodyReview",
  "retentionReview",
  "restoreEvidence"
];
async function temporary() {
  const path = await mkdtemp(join(tmpdir(), "alvitra-cycle-synthetic-"));
  directories.push(path);
  return path;
}
afterEach(async () => {
  for (const path of directories.splice(0)) {
    expect(dirname(resolve(path))).toBe(resolve(tmpdir()));
    expect(basename(path)).toMatch(/^alvitra-cycle-synthetic-/u);
    await rm(path, { recursive: true, force: true });
  }
});
function fixture(minutes = 1) {
  const events: string[] = [];
  const date = () => new Date(Date.parse(snapshotAt) + minutes * 60000);
  const encrypted = {
    version: 1 as const,
    backupId: "00000000-0000-4000-8000-000000000001",
    sourceRef: "synthetic-local",
    snapshotAt,
    dumpSha256: sha,
    archiveSha256: "b".repeat(64),
    archiveBytes: 2048,
    publicKeySha256: "c".repeat(64)
  };
  let calls = 0;
  const adapters = {
    environment: "synthetic-local-fixture" as const,
    tryAcquire: vi.fn(async () => {
      events.push("lock");
      return true;
    }),
    release: vi.fn(async () => {
      events.push("unlock");
    }),
    snapshot: vi.fn(async () => {
      events.push("snapshot");
      return { sourceRef: "synthetic-local" as const, snapshotAt, dumpSha256: sha };
    }),
    encrypt: vi.fn(async () => {
      events.push("encrypt");
      return { ...encrypted };
    }),
    deliver: vi.fn(async () => {
      events.push("deliver");
      return {
        backupId: encrypted.backupId,
        archiveSha256: encrypted.archiveSha256,
        archiveBytes: encrypted.archiveBytes,
        verifiedAt: date().toISOString()
      };
    }),
    commitReceipt: vi.fn(async () => {
      events.push("receipt");
    }),
    now: () => (++calls === 1 ? new Date(snapshotAt) : date())
  } satisfies SyntheticBackupCycleAdapters;
  return { adapters, events, encrypted };
}

it("AC-7017: preparação vigente mantém as sete revisões pendentes e plano negativo", () => {
  const result = prepareBackupExecution(preparation);
  expect(result).toEqual({
    activationAuthorized: false,
    configurationComplete: false,
    pending: reviewFields,
    stages: ["snapshot", "encrypt", "deliver", "verify", "receipt"],
    scheduleProposalUtc: "*/15 * * * *",
    rpoMinutes: 60,
    rtoMinutes: 120
  });
});
it("AC-7017: preencher referências não ativa ou executa a rotina", () => {
  const completed = { ...preparation };
  for (const field of reviewFields) completed[field] = "docs/reviews/decisao-ficticia.md";
  expect(prepareBackupExecution(completed)).toMatchObject({
    activationAuthorized: false,
    configurationComplete: true,
    pending: []
  });
});
it.each([
  null,
  [],
  "secret",
  {},
  { ...preparation, token: "PRIVATE-DO-NOT-ECHO" },
  { ...preparation, enabled: true },
  { ...preparation, activationAuthorized: true },
  { ...preparation, scheduleProposalUtc: "*/60 * * * *" },
  { ...preparation, rpoMinutes: 61 },
  { ...preparation, executorReview: true },
  { ...preparation, executorReview: "https://secret.invalid" },
  { ...preparation, executorReview: "docs/../secrets.md" }
])("AC-7017: recusa preparação inválida sem eco (%#)", (value) => {
  expect(() => prepareBackupExecution(value)).toThrow("Preparação de backup inválida");
  try {
    prepareBackupExecution(value);
  } catch (error) {
    expect(String(error)).not.toContain("PRIVATE-DO-NOT-ECHO");
  }
});
it.each(
  [
    [],
    ["--preparation=relative.json"],
    ["--preparation=C:\\fixture.txt"],
    ["--execute"],
    ["--preparation=C:\\a.json", "--execute"]
  ].map((args) => ({ args }))
)("AC-7017: CLI não aceita execução nem caminhos implícitos (%#)", async ({ args }) => {
  await expect(runBackupPreparation(args)).rejects.toThrow();
});
it("AC-7017: CLI lê somente JSON explícito sem conexão", async () => {
  const directory = await temporary(),
    file = join(directory, "preparation.json");
  await writeFile(file, JSON.stringify(preparation));
  expect(await runBackupPreparation([`--preparation=${file}`])).toEqual(
    prepareBackupExecution(preparation)
  );
  expect(await backupPreparationResult([`--preparation=${file}`])).toEqual({
    exitCode: 0,
    report: prepareBackupExecution(preparation)
  });
  await writeFile(file, "PRIVATE-FICTITIOUS-INVALID-JSON");
  expect(await backupPreparationResult([`--preparation=${file}`])).toEqual({
    exitCode: 1,
    report: { code: "backup_preparation_invalid", activationAuthorized: false }
  });
});
it.each([undefined, "", "approved", "synthetic-only"])(
  "AC-7018: confirmação ausente/divergente impede todos os adaptadores (%#)",
  async (confirmation) => {
    const f = fixture();
    expect(await runSyntheticBackupCycle(confirmation, f.adapters)).toMatchObject({
      code: "synthetic_backup_cycle_failed",
      stage: "preflight",
      activationAuthorized: false
    });
    expect(f.events).toEqual([]);
  }
);
it("AC-7018: ambiente remoto não passa por marcador da fixture", async () => {
  const f = fixture();
  const adapters = {
    ...f.adapters,
    environment: "production"
  } as unknown as SyntheticBackupCycleAdapters;
  expect(await runSyntheticBackupCycle("synthetic-local-only", adapters)).toMatchObject({
    stage: "preflight"
  });
  expect(f.events).toEqual([]);
});
it("AC-7018: lock ocupado não inicia snapshot nem libera lock alheio", async () => {
  const f = fixture();
  f.adapters.tryAcquire.mockResolvedValue(false);
  expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
    code: "synthetic_backup_cycle_busy"
  });
  expect(f.adapters.snapshot).not.toHaveBeenCalled();
  expect(f.adapters.release).not.toHaveBeenCalled();
});
it("AC-7018: duas execuções concorrentes fazem somente um snapshot e uma entrega", async () => {
  const f = fixture();
  let held = false;
  let resume = () => {};
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  f.adapters.tryAcquire.mockImplementation(async () => {
    if (held) return false;
    held = true;
    return true;
  });
  f.adapters.snapshot.mockImplementation(async () => {
    await wait;
    return { sourceRef: "synthetic-local", snapshotAt, dumpSha256: sha };
  });
  const first = runSyntheticBackupCycle("synthetic-local-only", f.adapters);
  const second = await runSyntheticBackupCycle("synthetic-local-only", f.adapters);
  expect(second.code).toBe("synthetic_backup_cycle_busy");
  resume();
  expect((await first).code).toBe("synthetic_backup_cycle_recorded");
  expect(f.adapters.snapshot).toHaveBeenCalledTimes(1);
  expect(f.adapters.deliver).toHaveBeenCalledTimes(1);
  expect(f.adapters.release).toHaveBeenCalledTimes(1);
});
it("AC-7018: ciclo respeita a ordem e confirma recibo só depois da entrega verificada", async () => {
  const f = fixture();
  expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
    code: "synthetic_backup_cycle_recorded",
    activationAuthorized: false,
    freshness: { state: "healthy", ageMinutes: 1, rpoSatisfied: true }
  });
  expect(f.events).toEqual(["lock", "snapshot", "encrypt", "deliver", "receipt", "unlock"]);
  expect(f.adapters.commitReceipt).toHaveBeenCalledWith({
    ...f.encrypted,
    verifiedAt: "2026-12-03T12:01:00.000Z"
  });
});
it.each(["tryAcquire", "snapshot", "encrypt", "deliver", "commitReceipt", "release"] as const)(
  "AC-7019: falha em %s não é sucesso nem retry e não vaza erro",
  async (name) => {
    const f = fixture();
    f.adapters[name].mockRejectedValue(Error("PRIVATE-CREDENTIAL-FICTITIOUS"));
    const result = await runSyntheticBackupCycle("synthetic-local-only", f.adapters);
    expect(result.code).toBe("synthetic_backup_cycle_failed");
    expect(JSON.stringify(result)).not.toContain("PRIVATE-CREDENTIAL");
    expect(f.adapters[name]).toHaveBeenCalledTimes(1);
    if (name !== "tryAcquire") expect(f.adapters.release).toHaveBeenCalledTimes(1);
    else expect(f.adapters.release).not.toHaveBeenCalled();
    if (["tryAcquire", "snapshot", "encrypt", "deliver"].includes(name))
      expect(f.adapters.commitReceipt).not.toHaveBeenCalled();
  }
);
it.each([
  { unexpected: "PRIVATE-FICTITIOUS-FIELD" },
  { dumpSha256: "d".repeat(64) },
  { sourceRef: "another" },
  { snapshotAt: "invalid" },
  { version: 2 },
  { backupId: "bad" },
  { archiveSha256: "bad" },
  { publicKeySha256: "bad" },
  { archiveBytes: 0 },
  { archiveBytes: 1.5 },
  { archiveBytes: Number.MAX_SAFE_INTEGER }
])("AC-7019: cifra divergente impede entrega (%#)", async (patch) => {
  const f = fixture();
  f.adapters.encrypt.mockResolvedValue({ ...f.encrypted, ...patch } as typeof f.encrypted);
  expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
    stage: "encrypt"
  });
  expect(f.adapters.deliver).not.toHaveBeenCalled();
});
it.each([
  { unexpected: "PRIVATE-FICTITIOUS-FIELD" },
  { sourceRef: "production" },
  { snapshotAt: "bad" },
  { dumpSha256: "bad" },
  { snapshotAt: "2026-12-03T12:01:00.000Z" },
  { snapshotAt: "2026-12-03T10:00:00.000Z" }
])("AC-7019: snapshot inválido impede cifra (%#)", async (patch) => {
  const f = fixture();
  f.adapters.snapshot.mockResolvedValue({
    sourceRef: "synthetic-local",
    snapshotAt,
    dumpSha256: sha,
    ...patch
  } as Awaited<ReturnType<typeof f.adapters.snapshot>>);
  expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
    stage: "snapshot"
  });
  expect(f.adapters.encrypt).not.toHaveBeenCalled();
});
it.each([
  { unexpected: "PRIVATE-FICTITIOUS-FIELD" },
  { backupId: "bad" },
  { archiveSha256: "d".repeat(64) },
  { archiveBytes: 2049 },
  { verifiedAt: "bad" },
  { verifiedAt: "2026-12-03T11:59:00.000Z" },
  { verifiedAt: "2026-12-03T12:02:00.000Z" }
])("AC-7019: entrega divergente/incerta não grava recibo (%#)", async (patch) => {
  const f = fixture();
  f.adapters.deliver.mockResolvedValue({
    backupId: f.encrypted.backupId,
    archiveSha256: f.encrypted.archiveSha256,
    archiveBytes: f.encrypted.archiveBytes,
    verifiedAt: "2026-12-03T12:01:00.000Z",
    ...patch
  });
  expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
    stage: "verify",
    delivery: "unknown",
    receiptAcknowledged: false
  });
  expect(f.adapters.commitReceipt).not.toHaveBeenCalled();
  expect(f.adapters.deliver).toHaveBeenCalledTimes(1);
});
it.each([
  [45, "late", true],
  [60, "unavailable", false]
] as const)(
  "AC-7020: entrega aos %imin conserva idade desde snapshot",
  async (minutes, state, rpoSatisfied) => {
    const f = fixture(minutes);
    expect(await runSyntheticBackupCycle("synthetic-local-only", f.adapters)).toMatchObject({
      code: "synthetic_backup_cycle_recorded",
      activationAuthorized: false,
      freshness: { state, ageMinutes: minutes, rpoSatisfied }
    });
  }
);
it("AC-7018/7020: composição cifra bytes fictícios, confere destino local e recupera sem banco/rede", async () => {
  const directory = await temporary(),
    input = join(directory, "fixture.dump"),
    archive = join(directory, "fixture.enc"),
    destination = join(directory, "destination.enc"),
    restored = join(directory, "restored.dump");
  const bytes = Buffer.from("SOMENTE DADOS FICTÍCIOS: conversa, original e recibo sintéticos.");
  await writeFile(input, bytes);
  const passphrase = "FICTICIA EXCLUSIVA DO ENSAIO LOCAL";
  const keys = await createBackupRecoveryKeys(passphrase);
  let receiptSha = "";
  const result = await runSyntheticBackupCycle("synthetic-local-only", {
    environment: "synthetic-local-fixture",
    tryAcquire: async () => true,
    release: async () => {},
    now: () => new Date("2026-12-03T12:01:00.000Z"),
    snapshot: async () => ({
      sourceRef: "synthetic-local",
      snapshotAt,
      dumpSha256: createHash("sha256").update(bytes).digest("hex")
    }),
    encrypt: (snapshot) =>
      encryptBackupFile({
        input,
        output: archive,
        publicKeyPem: keys.publicKey,
        sourceRef: snapshot.sourceRef,
        snapshotAt: snapshot.snapshotAt
      }),
    deliver: async (receipt) => {
      await copyFile(archive, destination);
      return {
        backupId: receipt.backupId,
        archiveSha256: await backupFileSha256(destination),
        archiveBytes: (await readFile(destination)).length,
        verifiedAt: "2026-12-03T12:01:00.000Z"
      };
    },
    commitReceipt: async (receipt) => {
      receiptSha = receipt.archiveSha256;
    }
  });
  expect(result.code).toBe("synthetic_backup_cycle_recorded");
  await decryptBackupFile({
    input: destination,
    output: restored,
    privateKeyPem: keys.privateKey,
    passphrase,
    expectedArchiveSha256: receiptSha
  });
  expect(await readFile(restored)).toEqual(bytes);
  expect(await readFile(input)).toEqual(bytes);
}, 20000);
