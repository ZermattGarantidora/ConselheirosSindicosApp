/** Storage/transfer envelope only; it neither approves cost nor starts/cleans up copies. */
export function backupCapacityEstimate(encryptedArchiveBytes: number) {
  if (
    !Number.isSafeInteger(encryptedArchiveBytes) ||
    encryptedArchiveBytes < 1 ||
    encryptedArchiveBytes > 32 * 1024 ** 3 + 16384
  )
    throw Error("Tamanho medido da cópia inválido.");
  const copiesPerDay = 96;
  const proposalRetentionDays = 7;
  const copiesForRetention = copiesPerDay * proposalRetentionDays;
  return Object.freeze({
    encryptedArchiveBytes,
    copiesPerDay,
    proposalRetentionDays,
    copiesForRetention,
    minimumTransferBytesPerDay: encryptedArchiveBytes * copiesPerDay,
    minimumRetainedBytes: encryptedArchiveBytes * copiesForRetention,
    destinationBytesWithTwentyPercentMargin: Math.ceil(
      encryptedArchiveBytes * copiesForRetention * 1.2
    ),
    minimumStagingBytes: encryptedArchiveBytes * 2,
    retentionApproved: false as const,
    automaticDeletion: false as const,
    activationAuthorized: false as const
  });
}
