import assert from "node:assert/strict";
import { parseObservedExecutionRehearsal } from "./observed-execution-rehearsal-mode.js";
export const realPilotSqlConfirmation = "synthetic-real-pilot-only";
/** Extra confirmation is deliberately independent of the already-completed Spec 087 rehearsal. */
export function parseRealPilotRehearsal(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>
) {
  assert.equal(environment.REAL_PILOT_SQL_CONFIRMATION, realPilotSqlConfirmation);
  return parseObservedExecutionRehearsal(args, environment);
}
