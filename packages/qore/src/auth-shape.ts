import { z } from "zod";

/** The only signature scheme: ML-DSA-87 over the QoreSign message format. */
export const AUTH_SCHEME = "ml-dsa-87";
/** An ML-DSA-87 signature is 4,627 bytes; its padded base64 text is 6,172 characters. */
export const AUTH_SIGNATURE_BYTES = 4627;
export const AUTH_SIGNATURE_BASE64_MAX = 6172;
/** The signer is a 0x address (42 characters). Matching is case-insensitive. */
export const AUTH_SIGNER_MAX = 42;

/** Shape of `auth` inside a sealed request or report. Length-limited so an oversized field is refused when parsed. */
export const authSchema = z
  .object({
    scheme: z.literal(AUTH_SCHEME),
    signer: z.string().max(AUTH_SIGNER_MAX),
    signature: z.string().max(AUTH_SIGNATURE_BASE64_MAX),
  })
  .strict();

export type MessageAuth = z.infer<typeof authSchema>;
