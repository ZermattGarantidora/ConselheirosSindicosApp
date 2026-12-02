export function backupFreshness(
  receipt: { snapshotAt: string; verifiedAt: string; archiveSha256: string } | undefined,
  now: Date
): { state: "healthy" | "late" | "unavailable"; ageMinutes: number | null; rpoSatisfied: boolean } {
  const fail = { state: "unavailable" as const, ageMinutes: null, rpoSatisfied: false };
  if (!receipt || !/^[a-f0-9]{64}$/u.test(receipt.archiveSha256)) return fail;
  const snapshot = Date.parse(receipt.snapshotAt),
    verified = Date.parse(receipt.verifiedAt),
    current = now.getTime();
  if (
    ![snapshot, verified, current].every(Number.isFinite) ||
    snapshot > verified ||
    verified > current
  )
    return fail;
  const ageMinutes = (current - snapshot) / 60000;
  return {
    state: ageMinutes >= 60 ? "unavailable" : ageMinutes >= 45 ? "late" : "healthy",
    ageMinutes,
    rpoSatisfied: ageMinutes < 60
  };
}
