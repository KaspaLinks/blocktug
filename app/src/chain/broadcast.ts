// ADR 0026: every transaction goes to several public nodes at once, as in kaspa-pong (up to 5 nodes).
// A hanging or failed node then no longer costs a pull. Pure logic without the SDK so it can be tested.

export interface BroadcastNode {
  /** for recognising it, e.g. the URL */
  readonly id: string;
  /** Hands the transaction to this node, returns the transaction ID */
  submit(): Promise<string>;
}

export interface BroadcastTx {
  id: string;
  /** IDs of the transactions whose outputs this one spends (parents) */
  parents: readonly string[];
}

/** How long a single node may take for one transaction. */
export const NODE_SUBMIT_TIMEOUT_MS = 8000;
/** How many sends per node the broadcaster remembers for ordering. */
const REMEMBER = 4000;

/** Makes a promise fail after `ms` if it has not settled by then. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Node did not answer within ${ms / 1000} s.`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export class Broadcaster {
  /** per node: transaction ID → send. A child only goes to a node once its parent is done there. */
  private readonly sent = new Map<string, Map<string, Promise<void>>>();

  /**
   * Hands the transaction to all nodes. The first one to accept it counts; it is only rejected
   * when all reject it. Then the first node's (the main node's) error applies.
   */
  async send(nodes: readonly BroadcastNode[], tx: BroadcastTx): Promise<string> {
    if (!nodes.length) throw new Error('No connection to the Kaspa network.');
    const attempts = nodes.map((node) => {
      const sent = this.sentFor(node.id);
      const parents = tx.parents.map((p) => sent.get(p)).filter((p): p is Promise<void> => p !== undefined);
      const attempt = Promise.all(parents).then(() => withTimeout(node.submit(), NODE_SUBMIT_TIMEOUT_MS));
      sent.set(
        tx.id,
        attempt.then(
          () => undefined,
          () => undefined,
        ),
      );
      if (sent.size > REMEMBER) sent.delete(sent.keys().next().value as string);
      return attempt;
    });
    try {
      return await Promise.any(attempts);
    } catch (err) {
      const first = err instanceof AggregateError ? err.errors[0] : err;
      throw first instanceof Error ? first : new Error(String(first));
    }
  }

  /** Node is gone: forget its ordering */
  forget(nodeId: string): void {
    this.sent.delete(nodeId);
  }

  private sentFor(id: string): Map<string, Promise<void>> {
    let map = this.sent.get(id);
    if (!map) {
      map = new Map();
      this.sent.set(id, map);
    }
    return map;
  }
}
