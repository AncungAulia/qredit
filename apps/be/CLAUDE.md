# CLAUDE.md — apps/be

The Qredit backend (api.qredit.fun): mailbox API, relayer, vault watcher, operator-window keeper, test-funds faucet. Bun + Hono + Supabase Postgres (schema `qredit`).

- Run: `bun run dev` (reads `.env`). Tests: `bun test` (PGlite in-process, no network). Types: `bun run typecheck`.
- Migrations: add `migrations/NNN_name.sql`; never edit an applied one. `bun run migrate` applies pending files; the server also applies them at boot.
- Every module takes its dependencies as arguments (db, chain adapters); keep it that way so tests stay offline.
- This process holds the relayer, treasury and operator keys and runs no AI. Engine routes require `Authorization: Bearer $ENGINE_TOKEN`.
- Read the repo-root CLAUDE.md rules; secrets only in `.env`.

## Smoke test on qorechain-diana

- `/health`, `/v1/relayer`, `/v1/envelopes` answered against Supabase (schema `qredit`, migration 001 applied).
- `/v1/faucet` sent test QOR and faucet fUSD in one hybrid `MsgSend`: tx `1184BE3C661EF9F07C37C1C29944E0E2BDB73E5104713571BED3D3E3524C612E`; a second call within the cooldown answered 429.
- Relay and window renewal are exercised end to end in the engine plan, once the agent vaults exist.

## Public exposure

- Client ip = the valid ip in the header named by `CLIENT_IP_HEADER` when set (the hosted api uses `x-real-ip`, which Railway's edge overwrites; only set it when the edge does), else the `x-forwarded-for` entry the trusted proxy appended (`TRUSTED_PROXY_HOPS`, default 1; 0 ignores the header), else the socket peer. Leftmost entries are never trusted. The origin must be reachable only through the proxy, otherwise a direct caller can set the header.
- Body limits: 300 KB for `POST /v1/envelopes`, 16 KB elsewhere (413); `Bun.serve` caps at 512 KB.
- Rate limits (`RATE_ENVELOPES_PER_MIN` 30, `RATE_CARDS_PER_MIN` 10, `RATE_FAUCET_PER_MIN` 5, per client ip, 429 with `retryAfter`) are in memory and **per instance**: this is a single-instance deployment; scaling out needs a shared store. Engine-authenticated envelope posts are not limited.
- The faucet also has a global cap (`FAUCET_DAILY_CAP`, default 200 grants per rolling 24 h, 503 when reached). A grant is cancelled only when nothing was broadcast (`BroadcastRefused`); once a hash may exist it is never released.
- `/v1/decisions` (GET) is public by design: the decision log is a transparency feature and contains no private data.

## Layout

- `src/server.ts` wiring only; `src/config.ts` env parsing.
- `src/db/`: `client.ts` (Db, pgDb, memoryDb), `migrate.ts`, `store/` (queries by domain: businesses, orders, envelopes, cards, decisions, faucet, watcher-state; import through `store/index.ts`).
- `src/chain/`: keys, tx, vault, address adapters.
- `src/services/`: relayer, watcher, windows, faucet, cards (business logic, dependencies injected).
- `src/http/`: `app.ts` (middleware + route mounting), `middleware/` (engine-auth, client-ip, rate-limit, body-limit), `routes/` (one file per resource), `validation.ts` (shared schemas and helpers).
- `src/lib/`: generic helpers (hash, ratelimit, ttl-cache, expiring).
- `test/` mirrors `src/`; `test/helpers/db.ts` gives one migrated PGlite per test file, truncated between tests.
- Vault v2 (migration 003): businesses are keyed by vault and carry `version` (1 or 2) and `ended`; a slug has at most one vault per version, and `GET /v1/businesses/:slug` returns the newest. Orders add `in_review`, `settled` and `rejected` (`delivered` stays the final status of v1 orders), with `review_ends` and `refund`. The watcher decodes each vault with the events of its version (`VAULT_EVENTS_V1` or `VAULT_EVENTS`); `LoanEnded` sets `ended` once and `AgentRotated` moves the business's spender and operator, which the relayer and the window keeper read. `GET /v1/businesses` adds `stats` (delivered, rejected, unique buyers) per vault.

## Retired vaults

- `businesses.retired` marks a vault replaced by a fresh one of the same version (migration 004). Registering a different vault for a slug and version retires the old row in the same transaction; registering the same vault again changes nothing.
- The watcher still syncs retired vaults. The relayer allow-list and the operator windows (`services/live-vaults.ts`) skip them. `getBusiness` returns the newest live row; the list returns every row and the web app filters.

## Report signatures

- `POST /v1/report-signatures` (agent token) takes `{ vault, orderId, reportHash }` and returns a `MessageAuth`: the report is signed with the ML-DSA-87 key of the vault's operator. Route: `http/routes/report-signatures.ts` (strict body, 78-digit decimal id); service: `services/report-signer.ts`, built by `reportSignerFor` in `server.ts`.
- Only a text built here by `reportText` is signed; the caller cannot send text, signer, chain or operator. The text is signed in the QoreSign message format (`signText`).
- Order of checks: live v2 vault (`findLiveVault` in `services/live-vaults.ts`, the same filter the relayer and window keeper use) -> order exists in that vault and is `open` or `claimed` -> `operator()` read from the vault on chain -> that address is a held operator account -> sign -> verify the signature with the account's own public key (local) before returning it. The database operator column never picks the key.
- The relayer and treasury accounts can never sign: `reportSignerFor` requires both, and drops an operator account equal to either (letter case ignored) with one startup warning that gives only a count.
- Answers: 422 for a refusal (fixed message), 503 when the chain read fails or times out (so the agent can tell it apart), 500 `internal error` for a database, signing or own-check failure. Exactly one log line per request (`[report-sign] vault= order= result=`); never the hash, text, signature, key or a raw error.
- The `operator()` read uses its own viem client (`operatorClient` in `server.ts`: 3 s timeout, no retries) because the agent makes a few short attempts and viem's default retries would outlast them. The shared client keeps its defaults for the watcher.
- The database can lag the chain, so a just-settled order may still look `claimed`; signing is harmless then (the vault refuses a second delivery) and the call has no side effects.
