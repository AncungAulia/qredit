# Signed messages plan

**Goal:** sign both private messages of an order with ML-DSA-87, and check each signature against the key registered on chain. The buyer signs the request. The business's operator account signs the report.

**Not in scope:** contracts, vaults, database schema, agent keys, spending rules, EVM windows, payments and settlement. None of them change.

## Global constraints

- Use `@qorechain/qoresign` **0.1.0**, pinned exactly. `@qorechain/qoreseal` already uses it and `bun.lock` already has it. Do not change other versions.
- Signed bytes are `messagePqSignBytes(chainId, text)`, the QoreSign message format. Its prefix keeps the signature from being used as a transaction. Spike S3 showed that `pqcVerify` accepts this format.
- Public keys come from the chain, never from the message. A key counts only if it is registered, has proof of possession and is 2,592 bytes long.
- The agent never holds an operator's ML-DSA key, because that key can also open EVM windows.
- The backend signs only a text it builds itself. No route signs text or bytes chosen by the caller.
- Verification never throws because of untrusted input. A signature with the wrong length or encoding is invalid.
- Reports made before this change still open, shown as not signed.
- Interface text is in formal English, without slogans. UI changes are designed in `design/qredit.pen` first.
- Each fix or rule has a test that is seen to fail first. Nothing is deployed, merged or sent to the testnet without the developer's approval.

## What was checked before planning

| Question | Result |
|---|---|
| Can the current packages sign and verify? | Yes. A throwaway account signed with 0.1.0. Versions 0.1.0 and 0.2.0 and the SDK accepted the signature. Both versions built the same bytes; spike S3 used 0.2.0. |
| Are wrong messages refused? | Yes: changed input, another vault, another buyer, another key, another chain, a flipped byte and a short signature. |
| What does it cost? | About 35 ms to sign and 22 ms to verify on the development machine. The signature is 4,627 bytes. A signed request was about 10.5 KB once sealed; the limit is 300 KB. |
| Are the keys available? | The four operators and the developer's test wallet have registered keys with proof of possession. The backend already uses the operator keys to renew windows. An unlocked test wallet keeps its key in memory. |
| Does anything have to wait? | No. There is no contract to deploy, vault to create, loan to fund, key to register or database migration. A buyer can accept as soon as a report arrives. |
| Will the API image build? | Its install steps are the same as the agent's, and the agent image built with them. The API image itself has not been built since they changed. |

## Message formats

Both texts are built in one place, `packages/qore/src/signed.ts`. `digest(value)` is the keccak256 hash of the value as JSON, with object keys sorted at every level. The value is first converted to JSON and back, so both sides hash the same data. Addresses are lowercase.

```text
Request   "qredit-request-v1:" + digest({ buyer, vault, serviceId, input })
Report    "qredit-report-v1:"  + digest({ vault, orderId, reportHash })
          reportHash = digest(report without its "auth" field)

auth      { scheme: "ml-dsa-87", signer: "0x…", signature: "<base64>" }
```

- **Request:** sealed as `{ v: 1, serviceId, input, auth }`. The agent uses the buyer recorded in the vault, not a buyer named in the message. `auth.signer` must match that buyer. Each order already records the hash of its exact sealed request (`requestRef`), so no separate nonce is needed.
- **Report:** `auth` is the last field of the sealed report. The browser gets the operator from the sender of the delivery transaction, because only the vault's operator can deliver. This still works for older reports after an agent key rotation. `auth.signer` must match that sender.

### What the signatures do and do not prove

- The request signature proves that the buyer's account approved that content, for that vault and service.
- The report signature proves that the account that delivered the report approved its content, for that order. It does not prove which AI model wrote it. The backend holds the operator keys, so it could sign a false report. It was already trusted with these keys, and the threat model will say this.
- Delivery transactions still use the operator's classical key inside an EVM window.

## Compatibility: why the order matters

| Sender | Receiver | What happens |
|---|---|---|
| New app, signed request | **Old agent** | The old request format is strict, so the agent **declines the order**. |
| Old app, unsigned request | New agent | Works while signatures are optional. |
| New agent, signed report | **Old app** | The old app shows fields it does not know, so the report contains **thousands of extra characters**. |
| Old agent, unsigned report | New app | Opens, shown as not signed. |

The app must read signed reports **before** the agent sends them. The agent must accept signed requests **before** the app sends them. The app is therefore released twice:

```mermaid
flowchart TB
    A["1. API<br/>new signing route, not used yet"] --> B["2. Web app, release A<br/>reads signed reports, still sends unsigned requests"]
    B --> C["3. Agent<br/>accepts both request types, signs reports"]
    C --> D["4. Web app, release B<br/>sends signed requests"]
    D --> E["5. Agent, optional<br/>requires signed requests"]
```

## Tasks

### Task 1: shared signing code

**Files:** create `packages/qore/src/signed.ts` and `packages/qore/test/signed.test.ts`; change `packages/qore/src/seal.ts`, `packages/qore/src/index.ts`, `packages/qore/package.json` and `bun.lock`.

**Interfaces:**

```ts
export type MessageAuth = { scheme: "ml-dsa-87"; signer: string; signature: string };
export type AuthResult = "valid" | "missing" | "invalid";

export function requestText(o: { buyer: string; vault: string; serviceId: number; input: string }): string;
export function reportText(o: { vault: string; orderId: string; reportHash: `0x${string}` }): string;
export function reportDigest(report: Record<string, unknown>): `0x${string}`; // leaves out "auth"
export function signText(o: { chainId: string; secretKey: Uint8Array; signer: string; text: string }): MessageAuth;
/** `readKey` returns the proven on-chain key, or null when there is none. A network failure is thrown so callers can retry. */
export function checkAuth(o: {
  chainId: string; text: string; signer: string; auth: unknown;
  readKey: (address: string) => Promise<Uint8Array | null>;
}): Promise<AuthResult>;
```

`signed.ts` has its own package export, so pages do not load the cryptography code until it is needed. In `requestSchema`, `auth` is optional and limited in length. The schema stays strict.

**Tests:**
- Fixed examples for both texts.
- The digest does not depend on the order of object keys.
- A valid request and report pass.
- Each changed field fails.
- A signature for one vault, order or purpose fails for another.
- The wrong signer, key or chain fails.
- A flipped byte, wrong length, invalid base64 or unknown scheme fails without throwing.
- A missing `auth` gives `missing`.
- A key that is not registered or proven gives `invalid`.
- A failed key read throws.
- Unsigned requests still parse, while unknown fields are still refused.

### Task 2: API signs reports

**Files:** create `apps/be/src/services/report-signer.ts` and `apps/be/src/http/routes/report-signatures.ts`, with tests; change `apps/be/src/http/app.ts` and `apps/be/src/server.ts`.

**Interface:** `POST /v1/report-signatures` needs the agent token. Its body is `{ vault, orderId, reportHash }`, and it returns a `MessageAuth`. The backend signs only if:
- the fields have strict formats, and the vault is a live v2 vault
- the order exists and is `open` or `claimed`
- the vault's operator, read from the chain, is one of the accounts the backend holds

The backend builds the text with `reportText`. It logs only the vault, order id and result, never keys or signatures.

**Tests:**
- 401 without the token.
- Invalid input, an unknown or retired vault, a closed order and an operator the backend does not hold are refused.
- The returned signature is valid for that report, but not for another order or report.
- The caller cannot supply the text or the signer.
- All existing API tests still pass.

### Task 3: web app, release A (reads signed reports)

**Files:** change the Report frames in `design/qredit.pen`; change `inbox.api.ts`, `useInbox.ts`, `report.schema.ts`, `ReportPage.tsx` and their tests.

The report page adds a fourth check to the existing three:

| Result | Title | Detail | Report content |
|---|---|---|---|
| `valid` | Signed by the business | ML-DSA-87, checked with its on-chain key | Shown |
| `missing` | Not signed | This report has no signature | Shown |
| `invalid` | The signature does not match | The report cannot be trusted | **Hidden.** Accept stays disabled; Reject stays available |
| Could not be checked | Signature not checked | The chain did not respond, with **Try again** | Shown, with a warning that it has not been checked |

Until there is a result, the fourth check has a neutral state, because the signature is inside the sealed report:

| Page state | Title | Detail |
|---|---|---|
| Sealed or opening | Signature not checked yet | Checked after the report is opened |
| The envelope does not match the delivery | Signature not checked | The report was not opened |

When the signature is invalid:
- A "This report is hidden" panel replaces the report, and Download is removed. No part of the report's content is rendered.
- An order that is settled if the buyer does nothing must not hide that. While it is in review, the review bar says "Reject this report", shows the time left and the refund, and warns that a report counts as accepted if nothing is done. The panel's advice to reject appears only while the order can still be rejected.

Rules for the check:
- Parse the report before checking its signature, but check the original unsealed value, even when the page cannot show its format. Such a report keeps its current handling unless its signature is invalid; then it is hidden and Accept is blocked like any other.
- If the refund is not known yet, the texts do not state an amount, and Reject stays disabled until it is known, as today.
- While **Try again** is running, the report stays visible, its button says "Checking", and Accept is blocked. Reject stays available if the refund is known.
- An error while computing the digest counts as `invalid`. Only a failed read of the on-chain key or of the delivery transaction gives "Signature not checked".
- A deeply nested report must not crash the page.
- Accept stays disabled while the check is still running.

`auth` is a known field, so it never appears as a report row. The four checks form one column on a phone and two rows of two on wider screens. The **Try again** button has a touch area of at least 44 px on a phone. The design is in the Report frames of `design/qredit.pen`.

**Tests:** the waiting states; a digest error and a deeply nested report; each result and what it shows; no signature text in the rows; the signer comes from the delivery transaction, even after a key rotation; Accept and Reject in each state; older v1 and v2 reports still open.

### Task 4: agent

**Files:** change `engine/src/agent/seal.ts`, `pipeline.ts`, `api.ts`, `run.ts`, `engine/src/config.ts`, `engine/src/setup/demo-buyer.ts` and their tests.

**Requests:** after the agent opens a request, and **before it pays a supplier**, it checks `auth` against the buyer recorded in the vault.
- `valid`: continue.
- `invalid`: decline with the existing code 5. If nothing was paid, the buyer gets the full price back.
- `missing`: continue while signatures are optional. Once they are required, decline with code 5.
- The key could not be read: retry briefly, then use the existing retry path.
- If an earlier run already paid a supplier, the agent repeats the same check. A change in the buyer's key must not cause a second payment.

`REQUIRE_SIGNED_REQUESTS` is off by default. Step 5 turns it on.

**Reports:** the agent asks the API to sign, then checks the returned signature before sealing the report.
- A short timeout and up to three attempts limit the delay.
- If signing still fails, the agent **delivers the report unsigned** and logs the failure. The app shows **Not signed**, so this is visible. A signing problem cannot stop deliveries or start the 15-minute retry delay.
- An invalid returned signature is never sent.

**Tests:**
- A valid request is served.
- Each kind of invalid request is declined, **with no supplier payment**.
- Unsigned requests are accepted or declined according to the setting.
- A resumed order is never paid twice.
- The report signature matches the delivered report.
- A failed, slow or wrong signing response leads to an unsigned delivery.
- All existing agent tests still pass.

### Task 5: web app, release B (sends signed requests)

**Files:** change `apps/fe/src/modules/orders/api/orders.api.ts` and its tests.

The unlocked test wallet signs the request before it is sealed and paid for, without another prompt. The app also checks its own signature with the buyer's on-chain key. If signing or checking fails, the order stops before any payment and says that nothing was paid. QoreX is not affected, because orders always use the test wallet.

**Tests:** the request matches the buyer, vault, service and input; signing happens before sealing and payment; a failed signature or check sends nothing; existing order and double-payment tests still pass. The signing code must load only when an order is placed, which is checked in the production build.

### Task 6: documents

**After the live check**, update `README.md`, `JUDGE.md`, `docs/threat-model.md`, `docs/hosting.md` (release order) and `AI_USAGE.md`. Describe only what was seen to work, including an unsigned fallback. Add a live signed order to the receipts.

## Release and checks

Each step has its own pull request or deployment, and the next one starts only after its checks pass. Agent deployments wait until no order is open. Before each deployment, record the current version of that service.

| Step | What is released | Check before continuing | How to undo it |
|---|---|---|---|
| 1 | API | Health, orders and the relayer still answer; the watcher and all four windows still work; the new route returns 401 without a token | Redeploy the previous API |
| 2 | Web app, release A | An older report still opens as **Not signed**; the layout works on phone, tablet and desktop | Revert release A |
| 3 | Agent | A live order placed **with the unsigned app** is delivered, its report is **Signed by the business**, and Accept settles it | Redeploy the previous agent |
| 4 | Web app, release B | A live signed order is delivered and settled; the log shows that the request was checked | Revert release B |
| 5 | Agent requires signatures (optional) | Another live signed order is delivered; a recorded unsigned test order is declined and refunded | Turn the setting off and redeploy the agent |

**Undoing more than one step:** after release B, the previous agent would decline signed requests. Revert release B **before** returning to the previous agent. Release A must stay while signed reports exist, even if everything else is undone. If the API has to be undone, the agent delivers reports unsigned.

### Definition of done

- All suites pass with no fewer tests than now: `sc` 144, `packages/qore` 52, `apps/be` 116, `engine` 216 (1 skipped), `apps/fe` 757, `apps/landing` 15. Typecheck, lint and builds pass, including a local check of the API image's install step.
- Web screens were checked in a browser at phone, tablet and desktop widths.
- Two live orders ran from purchase to settlement: one unsigned request with a signed report (step 3), and one with both signed (step 4). Their signatures, payments and refunds match the chain.
- Reports delivered before this change still open.
- The documents describe exactly what was released.

### When to stop

Stop and tell the developer, without starting the next step, if a step's check fails twice, a fix would change the contracts or agent permissions, or the agreed cut-off arrives. Every step leaves a working app: buyers can still order, receive, accept and reject reports. If the work stops, the documents describe only the released steps.
