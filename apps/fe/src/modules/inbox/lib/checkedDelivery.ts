import { ReportDoesNotMatch, type Delivery } from "@/modules/inbox/api/inbox.api";

/** True when the error says that the hash on chain is not the hash of this delivery. */
export const isReplaced = (data: Delivery | undefined, error: unknown): boolean =>
  data !== undefined && error instanceof ReportDoesNotMatch && error.expected.toLowerCase() !== data.envelopeHash.toLowerCase();

/**
 * The delivery to use. One that was read and checked against the chain stays valid when a later read fails. Only a hash
 * on chain that is not the hash of this delivery takes it away, until a read succeeds (see useDeliveryQuery).
 */
export const checkedDelivery = (data: Delivery | undefined, error: unknown): Delivery | undefined => (isReplaced(data, error) ? undefined : data);
