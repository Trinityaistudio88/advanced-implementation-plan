/** An opaque invitation is never a license or authenticated session by itself. */
export const ACTIVATION_TTL_MS = 30 * 60 * 1000;
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export interface ActivationRecord {
  tokenHash: string;
  customerId: string;
  workspaceId: string;
  expiresAt: number;
}

/** The repository MUST enforce one atomic conditional consume with verified membership,
 * current active entitlement and unconsumed/unexpired state in the same transaction.
 * Do not implement via a separate read then update. */
export interface ActivationRepository {
  insert(record: ActivationRecord): Promise<void>;
  consume(input: Omit<ActivationRecord, "expiresAt"> & { now: number }): Promise<boolean>;
}

export async function hashActivationToken(token: string): Promise<string> {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
  );
}

/** Called only by the payment fulfillment/outbox after verified entitlement creation. */
export async function issueActivation(
  repository: ActivationRepository,
  customerId: string,
  workspaceId: string,
  now = Date.now(),
): Promise<{ token: string; expiresAt: number }> {
  if (!customerId || !workspaceId || !Number.isSafeInteger(now) || now < 0)
    throw new Error("invalid_activation_scope");
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = now + ACTIVATION_TTL_MS;
  await repository.insert({
    tokenHash: await hashActivationToken(token),
    customerId,
    workspaceId,
    expiresAt,
  });
  return { token, expiresAt };
}

/** Identity must be taken from a server-verified session, never from submitted email. */
export async function redeemActivation(
  repository: ActivationRepository,
  identity: {
    customerId: string;
    workspaceId: string;
    emailVerified: boolean;
    sessionActive: boolean;
  },
  token: string,
  now = Date.now(),
): Promise<boolean> {
  if (
    !identity.emailVerified ||
    !identity.sessionActive ||
    !identity.customerId ||
    !identity.workspaceId ||
    !/^[a-f0-9]{64}$/.test(token) ||
    !Number.isSafeInteger(now) ||
    now < 0
  )
    return false;
  return repository.consume({
    tokenHash: await hashActivationToken(token),
    customerId: identity.customerId,
    workspaceId: identity.workspaceId,
    now,
  });
}
