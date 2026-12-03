import type { EncryptedBackupReceipt } from "./backup-archive.js";
import { backupFreshness } from "./backup-freshness.js";

const reviewFields = [
  "sourceProjectReview",
  "destinationFolderReview",
  "executorReview",
  "credentialReview",
  "keyCustodyReview",
  "retentionReview",
  "restoreEvidence"
] as const;
const fixedPreparation = {
  version: 1,
  enabled: false,
  strategy: "own-encrypted-copies",
  scheduleProposalUtc: "*/15 * * * *",
  rpoMinutes: 60,
  rtoMinutes: 120,
  warningAfterMinutes: 45,
  activationAuthorized: false
} as const;
const stages = ["snapshot", "encrypt", "deliver", "verify", "receipt"] as const;
const digest = /^[a-f0-9]{64}$/u;
const isoDate = (value: string) =>
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const exactFields = (value: object, fields: readonly string[]) =>
  Object.keys(value).length === fields.length &&
  fields.every((field) => Object.hasOwn(value, field));

/** Preparation only. Review references never grant executable authorization. */
export function prepareBackupExecution(value: unknown) {
  const invalid = () => new Error("Preparação de backup inválida; confira os campos sem ativar.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const configuration = value as Record<string, unknown>;
  const keys = [...Object.keys(fixedPreparation), ...reviewFields];
  if (
    Object.keys(configuration).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(configuration, key)) ||
    Object.entries(fixedPreparation).some(([key, expected]) => configuration[key] !== expected)
  )
    throw invalid();
  const pending: string[] = [];
  for (const field of reviewFields) {
    const reference = configuration[field];
    if (reference === null) pending.push(field);
    else if (
      typeof reference !== "string" ||
      !/^docs\/[a-zA-Z0-9_./-]{1,180}\.md$/u.test(reference) ||
      reference.includes("..")
    )
      throw invalid();
  }
  return {
    activationAuthorized: false as const,
    configurationComplete: pending.length === 0,
    pending,
    stages: [...stages],
    scheduleProposalUtc: fixedPreparation.scheduleProposalUtc,
    rpoMinutes: fixedPreparation.rpoMinutes,
    rtoMinutes: fixedPreparation.rtoMinutes
  };
}

type Snapshot = Readonly<{ sourceRef: "synthetic-local"; snapshotAt: string; dumpSha256: string }>;
type Delivery = Readonly<{
  backupId: string;
  archiveSha256: string;
  archiveBytes: number;
  verifiedAt: string;
}>;
export type SyntheticBackupCycleAdapters = {
  environment: "synthetic-local-fixture";
  tryAcquire(): Promise<boolean>;
  release(): Promise<void>;
  snapshot(): Promise<Snapshot>;
  encrypt(snapshot: Snapshot): Promise<EncryptedBackupReceipt>;
  deliver(receipt: EncryptedBackupReceipt): Promise<Delivery>;
  commitReceipt(receipt: EncryptedBackupReceipt & { verifiedAt: string }): Promise<void>;
  now(): Date;
};
type Stage = "preflight" | "lock" | (typeof stages)[number] | "unlock";
type Failure = {
  code: "synthetic_backup_cycle_failed";
  stage: Stage;
  delivery: "not_attempted" | "unknown" | "verified";
  receiptAcknowledged: boolean;
  activationAuthorized: false;
};
type CycleResult =
  | Failure
  | {
      code: "synthetic_backup_cycle_busy";
      activationAuthorized: false;
    }
  | {
      code: "synthetic_backup_cycle_recorded";
      backupId: string;
      archiveSha256: string;
      freshness: ReturnType<typeof backupFreshness>;
      activationAuthorized: false;
    };

/** No production transport is wired. Call only with isolated synthetic fixture adapters. */
export async function runSyntheticBackupCycle(
  confirmation: string | undefined,
  adapters: SyntheticBackupCycleAdapters
): Promise<CycleResult> {
  let stage: Stage = "preflight";
  let acquired = false;
  let delivery: Failure["delivery"] = "not_attempted";
  let receiptAcknowledged = false;
  let result: CycleResult;
  const failure = (): Failure => ({
    code: "synthetic_backup_cycle_failed",
    stage,
    delivery,
    receiptAcknowledged,
    activationAuthorized: false
  });
  try {
    if (
      confirmation !== "synthetic-local-only" ||
      adapters.environment !== "synthetic-local-fixture"
    )
      throw Error();
    stage = "lock";
    acquired = await adapters.tryAcquire();
    if (!acquired) return { code: "synthetic_backup_cycle_busy", activationAuthorized: false };
    stage = "snapshot";
    const snapshot = Object.freeze({ ...(await adapters.snapshot()) });
    if (
      !exactFields(snapshot, ["sourceRef", "snapshotAt", "dumpSha256"]) ||
      snapshot.sourceRef !== "synthetic-local" ||
      !isoDate(snapshot.snapshotAt) ||
      !digest.test(snapshot.dumpSha256) ||
      !backupFreshness(
        { ...snapshot, archiveSha256: snapshot.dumpSha256, verifiedAt: snapshot.snapshotAt },
        adapters.now()
      ).rpoSatisfied
    )
      throw Error();
    stage = "encrypt";
    const encrypted = Object.freeze({ ...(await adapters.encrypt(snapshot)) });
    if (
      !exactFields(encrypted, [
        "version",
        "backupId",
        "sourceRef",
        "snapshotAt",
        "dumpSha256",
        "archiveSha256",
        "archiveBytes",
        "publicKeySha256"
      ]) ||
      encrypted.version !== 1 ||
      !/^[a-f0-9-]{36}$/u.test(encrypted.backupId) ||
      encrypted.sourceRef !== snapshot.sourceRef ||
      encrypted.snapshotAt !== snapshot.snapshotAt ||
      encrypted.dumpSha256 !== snapshot.dumpSha256 ||
      !digest.test(encrypted.archiveSha256) ||
      !digest.test(encrypted.publicKeySha256) ||
      !Number.isSafeInteger(encrypted.archiveBytes) ||
      encrypted.archiveBytes < 1 ||
      encrypted.archiveBytes > 32 * 1024 ** 3 + 16384
    )
      throw Error();
    stage = "deliver";
    delivery = "unknown";
    const observed = Object.freeze({ ...(await adapters.deliver(encrypted)) });
    stage = "verify";
    const freshness = backupFreshness(
      { ...encrypted, verifiedAt: observed.verifiedAt },
      adapters.now()
    );
    if (
      !exactFields(observed, ["backupId", "archiveSha256", "archiveBytes", "verifiedAt"]) ||
      observed.backupId !== encrypted.backupId ||
      observed.archiveSha256 !== encrypted.archiveSha256 ||
      observed.archiveBytes !== encrypted.archiveBytes ||
      !isoDate(observed.verifiedAt) ||
      freshness.ageMinutes === null
    )
      throw Error();
    delivery = "verified";
    stage = "receipt";
    await adapters.commitReceipt(Object.freeze({ ...encrypted, verifiedAt: observed.verifiedAt }));
    receiptAcknowledged = true;
    result = {
      code: "synthetic_backup_cycle_recorded",
      backupId: encrypted.backupId,
      archiveSha256: encrypted.archiveSha256,
      freshness,
      activationAuthorized: false
    };
  } catch {
    result = failure();
  } finally {
    if (acquired) {
      try {
        await adapters.release();
      } catch {
        stage = "unlock";
        result = failure();
      }
    }
  }
  return result!;
}
