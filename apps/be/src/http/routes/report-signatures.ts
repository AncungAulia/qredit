import type { Hono } from "hono";
import { z } from "zod";
import { ReportSignInternal, ReportSignRejected, ReportSignUnavailable, type SignReport } from "../../services/report-signer.ts";
import type { EngineAuth } from "../middleware/engine-auth.ts";
import { bad, evmAddress, hash32, parseBody } from "../validation.ts";

/** The caller names the report; it never supplies the text, the signer or the chain. Unknown fields are refused. The service lowercases the address and the hash. */
const bodySchema = z
  .object({
    vault: evmAddress,
    orderId: z.string().regex(/^(0|[1-9][0-9]{0,77})$/), // a uint256 in decimal, no leading zeros
    reportHash: hash32,
  })
  .strict();

export function reportSignatureRoutes(app: Hono, deps: { auth: EngineAuth; signReport: SignReport }): void {
  app.post("/v1/report-signatures", deps.auth.requireEngine, async (c) => {
    const b = await parseBody(c, bodySchema);
    if (!b) return bad(c, "invalid report signature request");
    try {
      return c.json(await deps.signReport(b));
    } catch (e) {
      if (e instanceof ReportSignRejected) return bad(c, e.message, 422);
      if (e instanceof ReportSignUnavailable) return bad(c, e.message, 503);
      // Already logged by the signer, once; answered here so the app-wide handler does not log it again.
      if (e instanceof ReportSignInternal) return c.json({ error: "internal error" }, 500);
      throw e;
    }
  });
}
