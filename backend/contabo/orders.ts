import type { SQL } from "bun";
import type { VerifiedOrder } from "../../src/domain/fulfillment";
import { productBySku, type Sku, type PackId } from "../../src/domain/pricing";
import type { OperationIdentity } from "./operations";

export function decodeSkus(raw: string): Sku[] {
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || value.some((sku) => typeof sku !== "string" || !productBySku(sku)))
    throw new Error("invalid_persisted_skus");
  return value as Sku[];
}

export function decodePacks(raw: string): PackId[] {
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || value.some((pack) => pack !== "quickstart"))
    throw new Error("invalid_persisted_packs");
  return value;
}

/** Canonical verified order journal. Explicit JSON text avoids driver-specific JSON decoding. */
export async function verifiedOrders(tx: SQL, who: OperationIdentity): Promise<VerifiedOrder[]> {
  const rows =
    await tx`SELECT id,customer_id,workspace_id,sequence,skus::text AS skus_json,payment_id,paid_minor,state
    FROM checkout_orders WHERE customer_id=${who.customer_id} AND workspace_id=${who.workspace_id} AND payment_id IS NOT NULL`;
  return rows.map(
    (r: {
      id: string;
      customer_id: string;
      workspace_id: string;
      sequence: string | number | bigint;
      skus_json: string;
      payment_id: string;
      paid_minor: number;
      state: VerifiedOrder["state"];
    }) => ({
      id: r.id,
      customerId: r.customer_id,
      workspaceId: r.workspace_id,
      sequence: Number(r.sequence),
      skus: decodeSkus(r.skus_json),
      paymentId: r.payment_id,
      paidMinor: r.paid_minor,
      currency: "USD",
      state: r.state,
    }),
  );
}
