import { requestSchema, type MessageAuth, type RelayRequest, type RelayResult } from "@qredit/qore";
import type { Order } from "./types.ts";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

/** The API answered 2xx, but not with a `MessageAuth`. The message is fixed, so it never repeats the reply. */
export class UnreadableReply extends Error {
  constructor() {
    super("the API's reply could not be read");
  }
}

/** Longer than the API's own 3 s chain read, so its 503 arrives before this client gives up. */
export const SIGN_TIMEOUT_MS = 5000;
/** The shared `auth` shape; a request holds it as an optional field. */
const authSchema = requestSchema.shape.auth.unwrap();

export type SignReportRequest = { vault: string; orderId: string; reportHash: `0x${string}` };

export type Decision = {
  vault: string; orderId: string;
  decision: "accepted" | "declined" | "delivered" | "failed";
  reason: string; suppliers: unknown[]; cost: bigint;
};

export function createApi(o: { url: string; token: string; fetch?: typeof fetch; timeoutMs?: number; signTimeoutMs?: number }) {
  const doFetch = o.fetch ?? fetch;
  const base = o.url.replace(/\/+$/, "");

  async function request(method: "GET" | "POST", path: string, body?: unknown, allow404 = false, timeoutMs = o.timeoutMs ?? 30_000): Promise<unknown | null> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(new Error(`request timed out: ${method} ${path}`)), timeoutMs);
    let res: Response;
    let text: string;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${o.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
      });
      text = await res.text();
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404 && allow404) return null;
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    if (!res.ok) {
      const err = (json as { error?: unknown } | null)?.error;
      throw new ApiError(res.status, typeof err === "string" ? err : text || `HTTP ${res.status}`);
    }
    return json;
  }

  return {
    async claim(vaults: string[]): Promise<Order | null> {
      const r = (await request("POST", "/v1/orders/claim", { vaults })) as { order: Order | null };
      return r.order ?? null;
    },
    async envelope(hash: string): Promise<string | null> {
      const r = (await request("GET", `/v1/envelopes/${hash}`, undefined, true)) as { body: string } | null;
      return r === null ? null : r.body;
    },
    async putReport(body: string): Promise<string> {
      return ((await request("POST", "/v1/envelopes", { kind: "report", body })) as { hash: string }).hash;
    },
    async decision(d: Decision): Promise<void> {
      await request("POST", "/v1/decisions", { ...d, cost: d.cost.toString() });
    },
    async card(qorAddress: string): Promise<unknown | null> {
      const r = (await request("GET", `/v1/cards/${qorAddress}`, undefined, true)) as { card: unknown } | null;
      return r === null ? null : r.card;
    },
    async relay(r: RelayRequest): Promise<RelayResult> {
      return (await request("POST", "/v1/relay", r)) as RelayResult;
    },
    /** The operator's signature for a report, with its own shorter timeout. It is not verified here: the caller checks it against the chain. */
    async signReport(r: SignReportRequest): Promise<MessageAuth> {
      const reply = authSchema.safeParse(await request("POST", "/v1/report-signatures", r, false, o.signTimeoutMs ?? SIGN_TIMEOUT_MS));
      if (!reply.success) throw new UnreadableReply();
      return reply.data;
    },
    async inReview(vault: string): Promise<{ orderId: string; reviewEnds: number | null }[]> {
      const r = (await request("GET", `/v1/orders?vault=${vault}&status=in_review`)) as { orderId: string; reviewEnds: number | null }[];
      return r.map((o) => ({ orderId: o.orderId, reviewEnds: o.reviewEnds }));
    },
    async relayer(): Promise<string> {
      return ((await request("GET", "/v1/relayer")) as { address: string }).address;
    },
  };
}
export type Api = ReturnType<typeof createApi>;
