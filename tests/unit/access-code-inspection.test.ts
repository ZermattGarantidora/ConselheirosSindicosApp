import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accessCodeInspectionUsers,
  inspectExistingAccessCodes
} from "../../apps/api/identity/access-code-inspection.js";
import {
  createLocalAccessCodeService,
  createLocalAccessCodeStore,
  localAccessSecret
} from "../../apps/api/identity/local-access-code-store.js";
import { createUserId } from "../../apps/api/identity/authorized-condominium-context.js";

const userId = "00000000-0000-4000-8000-000000000068";
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true });
});

describe("AC-6822: consulta operacional de códigos existentes", () => {
  it("seleciona somente contas permitidas pelo manifesto sintético", () => {
    expect(
      accessCodeInspectionUsers([], {
        ALVITRA_PERSISTENT_EXECUTION_POLICY: JSON.stringify({
          dataPolicyRevision: "synthetic-only-v2",
          allowedUserIds: [userId, userId]
        })
      })
    ).toEqual([userId]);
  });
  it("exige seleção explícita fora do manifesto sintético e recusa mutação", () => {
    expect(accessCodeInspectionUsers(["--user-id", userId], {})).toEqual([userId]);
    for (const args of [
      ["--new"],
      ["--user-id"],
      ["--user-id", "invalid"],
      ["--user-id", userId, "--new"]
    ])
      expect(() => accessCodeInspectionUsers(args, {})).toThrow();
    for (const policy of [
      undefined,
      "{",
      "null",
      JSON.stringify({ dataPolicyRevision: "real-pilot", allowedUserIds: [userId] }),
      JSON.stringify({ dataPolicyRevision: "synthetic", allowedUserIds: [] }),
      JSON.stringify({ dataPolicyRevision: "synthetic", allowedUserIds: [null] }),
      JSON.stringify({ dataPolicyRevision: "synthetic", allowedUserIds: Array(101).fill(userId) })
    ])
      expect(() =>
        accessCodeInspectionUsers([], { ALVITRA_PERSISTENT_EXECUTION_POLICY: policy })
      ).toThrow("informe --user-id");
    expect(() => accessCodeInspectionUsers(["--user-id", userId], { DEMO_MODE: "true" })).toThrow(
      "cofre local"
    );
  });
  it("recupera o mesmo código sem gravar nem revogar sessões", async () => {
    const directory = await mkdtemp(join(tmpdir(), "alvitra-inspection-"));
    directories.push(directory);
    const service = await createLocalAccessCodeService(directory);
    const code = await service.provision(userId);
    const session = (await service.login(code))!;
    const credential = (await createLocalAccessCodeStore(directory).findUserCredential(
      createUserId(userId)
    ))!;
    const before = await readFile(join(directory, "vault.json"), "utf8");
    const query = vi.fn().mockResolvedValue({ rows: [] });
    query.mockImplementation(async (sql: string) => ({
      rows: sql.startsWith("SELECT")
        ? [{ user_id: userId, revision: credential.revision, code_hash: credential.codeHash }]
        : []
    }));
    expect(
      await inspectExistingAccessCodes({ query }, await localAccessSecret(directory), [userId])
    ).toEqual([{ userId, code }]);
    expect(query.mock.calls).toEqual([
      ["BEGIN READ ONLY"],
      ["SET LOCAL ROLE app_runtime"],
      ["SET LOCAL statement_timeout = 5000"],
      ["SELECT * FROM app.find_user_access_code($1)", [userId]],
      ["SELECT * FROM app.find_user_access_code($1)", [userId]],
      ["ROLLBACK"]
    ]);
    expect(await readFile(join(directory, "vault.json"), "utf8")).toBe(before);
    expect(await service.authenticate(session.token)).toEqual(credential);
    const wrongSecret =
      (await localAccessSecret(directory)) === "f".repeat(64) ? "e".repeat(64) : "f".repeat(64);
    await expect(inspectExistingAccessCodes({ query }, wrongSecret, [userId])).rejects.toThrow();
    expect(query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
  });
  it("não inventa código e sempre fecha a transação aberta", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    expect(await inspectExistingAccessCodes({ query }, "a".repeat(64), [userId])).toEqual([
      { userId }
    ]);
    expect(query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
    query.mockClear();
    query.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(inspectExistingAccessCodes({ query }, "a".repeat(64), [userId])).rejects.toThrow();
    expect(query.mock.calls).toEqual([["BEGIN READ ONLY"]]);
    query.mockClear();
    query.mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce(new Error("role unavailable"));
    await expect(inspectExistingAccessCodes({ query }, "a".repeat(64), [userId])).rejects.toThrow();
    expect(query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
  });
  it("preserva o acesso existente quando outra conta da seleção não tem código", async () => {
    const directory = await mkdtemp(join(tmpdir(), "alvitra-inspection-mixed-"));
    directories.push(directory);
    const service = await createLocalAccessCodeService(directory);
    const code = await service.provision(userId);
    const session = (await service.login(code))!;
    const credential = (await createLocalAccessCodeStore(directory).findUserCredential(
      createUserId(userId)
    ))!;
    const missingUserId = "00000000-0000-4000-8000-000000000069";
    const before = await readFile(join(directory, "vault.json"), "utf8");
    const query = vi.fn();
    query.mockImplementation(async (sql: string, parameters?: unknown[]) => ({
      rows:
        sql.startsWith("SELECT") && parameters?.[0] === userId
          ? [{ user_id: userId, revision: credential.revision, code_hash: credential.codeHash }]
          : []
    }));
    expect(
      await inspectExistingAccessCodes({ query }, await localAccessSecret(directory), [
        missingUserId,
        userId
      ])
    ).toEqual([{ userId: missingUserId }, { userId, code }]);
    expect(await readFile(join(directory, "vault.json"), "utf8")).toBe(before);
    expect(await service.authenticate(session.token)).toEqual(credential);
    expect(query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
  });
  it("recusa a seleção inteira se a consulta falhar depois de uma conta válida", async () => {
    const directory = await mkdtemp(join(tmpdir(), "alvitra-inspection-partial-"));
    directories.push(directory);
    const service = await createLocalAccessCodeService(directory);
    const code = await service.provision(userId);
    const session = (await service.login(code))!;
    const credential = (await createLocalAccessCodeStore(directory).findUserCredential(
      createUserId(userId)
    ))!;
    const otherUserId = "00000000-0000-4000-8000-000000000069";
    const query = vi.fn();
    query.mockImplementation(async (sql: string, parameters?: unknown[]) => {
      if (parameters?.[0] === otherUserId) throw new Error("synthetic query failure");
      return {
        rows: sql.startsWith("SELECT")
          ? [{ user_id: userId, revision: credential.revision, code_hash: credential.codeHash }]
          : []
      };
    });
    await expect(
      inspectExistingAccessCodes({ query }, await localAccessSecret(directory), [
        userId,
        otherUserId
      ])
    ).rejects.toThrow("synthetic query failure");
    expect(query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
    expect(await service.authenticate(session.token)).toEqual(credential);
  });
  it("recusa segredo ou seleção inválidos antes de conectar", async () => {
    const query = vi.fn();
    for (const ids of [[], ["invalid"], Array(101).fill(userId)])
      await expect(inspectExistingAccessCodes({ query }, "a".repeat(64), ids)).rejects.toThrow();
    await expect(inspectExistingAccessCodes({ query }, "", [userId])).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
});
