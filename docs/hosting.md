# Hosting

| Address | What | Host |
|---|---|---|
| `qredit.fun`, `www.qredit.fun` | landing page (`apps/landing`) | Vercel, project `qredit-landing` |
| `app.qredit.fun` | web app (`apps/fe`) | Vercel, project `qredit-app` |
| `api.qredit.fun` | backend (`apps/be`) | Railway, service `api` |

Both Vercel projects are connected to the GitHub repository with `main` as the production branch. Each uses its app folder as the Root Directory. The web app settings are in [apps/fe/README.md](../apps/fe/README.md). The backend accepts browser requests from `app.qredit.fun`, not from the `*.vercel.app` addresses, so preview deployments of the web app show no backend data.

## Railway

Project `qredit`, environment `production`, three services built from the repo root with the Dockerfiles at the root.

| Service | Dockerfile | Role | Port | Public |
|---|---|---|---|---|
| `api` | `Dockerfile.be` | mailbox API, relayer, report signing, watcher, window keeper | 8787 | yes (`api-production-dae6bbfb.up.railway.app`, custom `api.qredit.fun`) |
| `suppliers` | `Dockerfile.engine`, `ENGINE_ROLE=suppliers` | simulated suppliers | 8788 | no |
| `agent` | `Dockerfile.engine`, `ENGINE_ROLE=agent` | agent runner (health on Railway's `PORT`) | - | no |

Services reach each other over Railway's private IPv6 network: `http://api.railway.internal:8787`, `http://suppliers.railway.internal:8788`. Every Bun server binds `::`. Ports are fixed variables, not reference variables.

## Variables (names only)

- `api`: `DATABASE_URL`, `ENGINE_TOKEN`, `IP_SALT`, `RELAYER_KEY`, `TREASURY_KEY`, `OPERATOR_KEYS`, `PORT=8787`, `TRUSTED_PROXY_HOPS=1`, `RAILWAY_DOCKERFILE_PATH`. Only names listed in `apps/be/.env.example` are sent.
- `suppliers`: `OWNER_ADDRESS`, `ENGINE_TOKEN`, `API_URL`, `PORT=8788`, `ENGINE_ROLE`, `RAILWAY_DOCKERFILE_PATH`.
- `agent`: `OWNER_ADDRESS`, `ENGINE_TOKEN`, `OPENROUTER_API_KEY`, `API_URL`, `SUPPLIERS_URL`, `ENGINE_KEYS_JSON`, `ENGINE_ROLE`, `REQUIRE_SIGNED_REQUESTS`, `RAILWAY_DOCKERFILE_PATH`.
- `ENGINE_KEYS_JSON` holds only `<slug>-agent.ed25519`, `<slug>-operator.privateKey`, `<slug>-seal.seed` for each business. No mnemonic, recovery code, spender, treasury, supplier or buyer key is deployed.

## Commands

`bun scripts/railway/deploy.ts <cmd>` with `RAILWAY_API_TOKEN` in the gitignored `.env.railway` (workspace token). Output has names, lengths and ids only.

- `project`: ensure project, environment, services, build variables and the api's Railway domain (idempotent).
- `vars`: upsert variables from `apps/be/.env`, `engine/.env` and the keystore; only changed names are written (`skipDeploys`).
- `up <service>`: creates a project token, runs `railway up --detach` with `RAILWAY_TOKEN` in the child env only, deletes the token, polls the deployment, prints the last log lines on failure.
- `logs <service>`, `status`, `cleanup` (deletes leftover `deploy-*` tokens), `domain` (adds `api.qredit.fun`, prints the DNS record).

## Redeploy and rotate

- Code change: `up <service>`. Variable change: `vars`, then `up <service>` (variables are applied at the next deploy).
- Require signed requests: `vars` always sends `REQUIRE_SIGNED_REQUESTS` to the agent as `true` or `false`, from `engine/.env` (`false` when it is not set there, so keep `REQUIRE_SIGNED_REQUESTS=true` in that file while it is required). Any other value stops `vars`. Turn it on only while the live web app signs its requests, and turn it off before undoing that: the agent declines every request without a signature. To turn it on or off: check on chain that no order is open (an open unsigned order would be declined), change the value, run `vars`, check again that no order is open, then run `up agent`. The change works only when the agent's startup log says `signed requests: required` (or `optional`); check this line before placing an order.
- Signed messages, release order: API, the web app that checks reports, the agent (with signed requests optional), the web app that signs requests, then signed requests required. Check each step live before the next one. Before deploying or undoing the suppliers or the agent, check on chain that no order is open.
- Signed messages, undo order: turn off the requirement and check that the agent's startup log says `optional`. Then undo the web app that signs requests, and then the agent, because the agent from before signed messages declines signed requests. That agent also has the older payment check, which reads a vault's whole history. Prefer a version that keeps the payment-check fix. A tab that is still open can keep sending signed requests, so watch for code 5 declines. Once signed reports exist, keep the web app that checks them. If the web app must be undone, use a web-only revert or a Vercel rollback, because the pull request that added report checks also changed the API and the agent. Then check which commit is live.
- Supplier payment checks (`chainPayments`) run in both `suppliers` and `agent`. After changing them, deploy `suppliers` and check its log. Check again that no order is open, then deploy `agent`.
- Rotate a key: change it locally (`apps/be/.env`, `engine/.env` or the keystore), run `vars`, redeploy the affected service.
- New or replaced vaults (`engine/deployments.json` changed): redeploy **all three** services. `suppliers` reads the vault list once at start and answers "unknown vault" (404) for a vault it does not know, which the agent treats as a definitive refusal and declines the order; `agent` and `api` also load the vaults at start. A new vault for a business that already has one: `bun --env-file=.env src/cli/owner.ts business create <slug>|all --replace` (in `engine`, with `API_URL` set) moves the current entry to `engine/deployments.v2-retired.json`, creates the vault, re-links the agent key and registers it with the api, which retires the old row; run `--replace` one slug at a time (never `all --replace` a second time); after an interrupted `--replace`, check `engine/deployments.json`: if the slug's entry is already the new vault, rerun without the flag, otherwise rerun `<slug> --replace`; deploy the agent and suppliers from the checkout where the CLI ran, then commit `deployments.json` and `deployments.v2-retired.json`; then redeploy **all three** services (the api first, so migration 004 is applied before the register call).
- The owner CLI registers businesses with `API_URL`; set `API_URL=https://api.qredit.fun` when running it against the hosted API (the `.env` default is the local server).

## Gas

These accounts pay fees in test QOR. When one runs out, its part of the service stops, while the websites and `/health` still respond.

| Account | Pays for | Cost | When it runs out |
|---|---|---|---|
| each `<slug>-operator` (four) | window renewals, and its own transactions (deliver, decline, settle) | 0.15 QOR per renewal; the keeper renews about every 5.6 hours, so about 0.65 QOR a day, plus gas for its own transactions | the window closes and the agent cannot deliver, decline or settle |
| `relayer` | supplier payments | 0.2 QOR each | supplier payments fail |
| `treasury` | faucet grants | 2 QOR plus a 0.06 QOR fee, and 50 fUSD, per grant | the faucet fails |

- Check: the `api` log shows `[windows] … insufficient funds` when an operator cannot pay for a renewal. Also check each balance at `GET https://api-testnet.qore.host/cosmos/bank/v1beta1/balances/<qor1 address>`. The addresses are in the README.
- Top up: claim from the fest faucet to the treasury address, then send QOR to the other accounts with the owner CLI. In `engine`, run `bun --env-file=.env src/cli/owner.ts fund treasury <qor per account> 0 <name...>` (for example, `relayer counterparty-check-operator`). The api uses the same treasury account, so do not run this while the api is sending a faucet grant.
- The window keeper checks every five minutes and reopens closed windows once the operator can pay.

## Cut-over rule

Only one backend may use the relayer and treasury keys at a time (shared account sequences). Stop any local backend before the Railway `api` serves, and never start a local one while it runs.

## Custom domain

Add at the DNS provider (Hostinger for qredit.fun):

- `CNAME api -> vypt94fw.up.railway.app` (traffic).
- `TXT _railway-verify.api -> railway-verify=<token>` (ownership). Railway issues no certificate until this record exists; read the token from the domain status in Railway (it is not a secret, but it is per domain).

Both records are set and the certificate is issued: `GET https://api.qredit.fun/health` returns `{"ok":true}`.

## Railway API names used (verified by introspection)

Mutations `projectCreate`, `serviceCreate`, `variableCollectionUpsert(skipDeploys)`, `serviceDomainCreate`, `customDomainCreate`, `projectTokenCreate`, `projectTokenDelete`; queries `apiToken { workspaces }`, `projects`, `project`, `variables`, `domains`, `deployments`, `buildLogs`, `deploymentLogs`. The workspace token cannot call `me`, and the Railway CLI rejects it, so the CLI is used only with a project token.

## Cost

Three always-on services on the Hobby plan (usage-billed per CPU, memory and egress). Check the Railway usage page before leaving it running.

## Known issues

- Both Dockerfiles pin `oven/bun:1.3.13` (the version used locally); the floating `1.3` tag moved to 1.3.14.
- Bun 1.3.14 (the floating `1.3` tag) crashed once on cold start with `require() async module ... is unsupported` (`@noble/hashes` / `@scure/base` through `@cosmjs`); with the 1.3.13 pin all three services start cleanly on the first try (verified after redeploy).
- The hosted api sets `CLIENT_IP_HEADER=x-real-ip`: Railway's edge overwrites that header, so the per-IP limits and the faucet cooldown key on the real client. Checked live: 15 requests to the 10 per minute card route, each with a different spoofed `X-Real-IP` and `X-Forwarded-For`, got 429 from the 11th.
