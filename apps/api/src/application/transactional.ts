import type { Transaction } from "./transaction";

/** Use-case shape accepted by the Transactional decorator. */
export interface Executable<Args extends unknown[], Result> {
  execute(...args: Args): Promise<Result>;
}

/** Runs one use-case execution inside a transaction, keeping transaction policy in composition. */
export class Transactional<Args extends unknown[], Result> implements Executable<Args, Result> {
  constructor(
    private readonly useCase: Executable<Args, Result>,
    private readonly transaction: Transaction,
  ) {}

  execute(...args: Args): Promise<Result> {
    return this.transaction.run(() => this.useCase.execute(...args));
  }
}
