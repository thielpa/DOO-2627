import { describe, expect, it } from "bun:test";
import { Transactional } from "../../src/application/transactional";

describe("Transactional", () => {
  it("runs the use case inside one transaction and forwards arguments and result", async () => {
    const calls: string[] = [];
    const transaction = {
      run: async <T>(work: () => Promise<T>) => {
        calls.push("transaction:start");
        const result = await work();
        calls.push("transaction:end");
        return result;
      },
    };
    const useCase = new Transactional(
      {
        execute: async (playerId: string, value: number) => {
          calls.push(`execute:${playerId}`);
          return value + 1;
        },
      },
      transaction,
    );

    await expect(useCase.execute("player-1", 4)).resolves.toBe(5);
    expect(calls).toEqual(["transaction:start", "execute:player-1", "transaction:end"]);
  });

  it("propagates use-case failures through the transaction", async () => {
    const failure = new Error("use case failed");
    const useCase = new Transactional(
      { execute: async () => Promise.reject(failure) },
      { run: async (work) => work() },
    );

    await expect(useCase.execute()).rejects.toBe(failure);
  });
});
