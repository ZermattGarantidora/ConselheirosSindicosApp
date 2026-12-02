import { expect, it } from "vitest";
import { backupFreshness } from "../../apps/api/operations/backup-freshness.js";
const receipt = {
  snapshotAt: "2026-12-02T12:00:00.000Z",
  verifiedAt: "2026-12-02T12:05:00.000Z",
  archiveSha256: "a".repeat(64)
};
it.each([
  [5, "healthy", true],
  [44, "healthy", true],
  [45, "late", true],
  [59, "late", true],
  [60, "unavailable", false],
  [90, "unavailable", false]
] as const)("AC-7015: idade %i tem estado %s", (minutes, state, rpoSatisfied) => {
  expect(
    backupFreshness(receipt, new Date(Date.parse(receipt.snapshotAt) + minutes * 60000))
  ).toEqual({ state, ageMinutes: minutes, rpoSatisfied });
});
it("AC-7015: upload recente não rejuvenesce snapshot antigo", () => {
  expect(
    backupFreshness(
      { ...receipt, verifiedAt: "2026-12-02T14:00:00.000Z" },
      new Date("2026-12-02T14:01:00.000Z")
    )
  ).toMatchObject({ state: "unavailable", rpoSatisfied: false, ageMinutes: 121 });
});
it.each([
  undefined,
  { ...receipt, archiveSha256: "bad" },
  { ...receipt, snapshotAt: "bad" },
  { ...receipt, snapshotAt: "2026-12-02T12:06:00.000Z" },
  { ...receipt, verifiedAt: "2027-01-01T00:00:00.000Z" }
])("AC-7015: ausência/relógio/metadado inválido falha %#", (value) => {
  expect(backupFreshness(value, new Date("2026-12-02T12:30:00.000Z"))).toEqual({
    state: "unavailable",
    ageMinutes: null,
    rpoSatisfied: false
  });
});
it("AC-7015: relógio inválido não atende RPO", () => {
  expect(backupFreshness(receipt, new Date(NaN)).rpoSatisfied).toBe(false);
});
