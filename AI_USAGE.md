# How AI was used to build Qredit

One developer designed and directed Qredit, and built it with a team of AI coding agents. **The developer decided what to build, set the rules for the agents, questioned their assumptions and tested the result. The agents wrote most of the code, and separate AI reviewers checked the main tasks.** Evidence settled whether something worked: a test that failed before the fix, a testnet transaction, or a check in the browser.

This page covers AI used during development and for the [demo video](https://youtu.be/cuSq-HHTYao). The AI agents inside the product are described in the [README](README.md).

| | |
|---|---|
| **Commits that credit Claude** | 374 of 375, not counting merges, when this page was last updated ([check it](#check-it-yourself)) |
| **Automated tests** | 1,947 passing: 1,803 TypeScript and 144 Solidity, including fuzz and invariant tests |
| **AI review** | Separate agents reviewed the main tasks and whole branches. [Eleven findings and their fixes](#what-the-ai-reviewers-caught) are listed below. |
| **Attack attempts** | Eight attempts recorded on the v2 vaults; all eight were refused. In a separate live test, the agent declined an [unsigned request](README.md#an-unsigned-request-is-declined). |
| **Plans and specs** | Nine [plans](docs/superpowers/plans) and two [designs](docs/superpowers/specs), all in the repository |

**Contents:** [What the developer did](#what-the-developer-did) · [Tools](#tools) · [Workflow](#workflow) · [One task from start to finish](#one-task-from-start-to-finish) · [What the AI reviewers caught](#what-the-ai-reviewers-caught) · [What AI generated](#what-ai-generated) · [What AI got wrong](#what-ai-got-wrong) · [How the work was checked](#how-the-work-was-checked) · [Check it yourself](#check-it-yourself)

---

## What the developer did

The developer set the direction, questioned the AI's assumptions and tested the result.

### Decisions that changed Qredit

| Situation | What the developer did | What changed |
|---|---|---|
| The first vault protected the spending of loan money, but left risks for lenders, buyers and owners. | Questioned its rules, then asked for a search for loopholes that could harm any type of user and for research on similar products | [Seven weaknesses](docs/superpowers/specs/2026-11-26-qredit-vault-v2-design.md#1-why) were found. Vault v2 added the bond, buyer review, default and key rotation. |
| The documentation said that QoreX did not support `signArbitrary`. | Questioned this, checked the extension and signed a test order | The contract accepted the ML-DSA-87 signature ([spike S3](engine/spikes/RESULTS.md)). Owners now sign their orders in QoreX. |
| The agents needed a way to share work and handle uncertainty. | Proposed one coordinator and smaller coding models that stop and ask when unsure | This became the [workflow](#workflow) for planned work. |
| The first plan had no backend or database. | Asked why, and chose a dedicated backend with Supabase | The [API](apps/be) handles the mailbox, relayer and event watcher. |
| Users would have needed QoreX. | Raised the idea of two ways in | Anyone can use a test wallet in the browser. Owners use QoreX to sign their orders. |
| The product could look like a small proof of concept. | Proposed four agents, each with its own job | Four businesses, each with its own vault, suppliers and rules |
| Tests and AI reviews had passed. | Used the live app as a buyer, and checked the sites on real screens | Found the slow status update, a missing transaction link and visual problems that those checks had missed ([examples](#what-ai-got-wrong)) |
| Signed requests and reports changed several live services. | Controlled the release in steps. Placed three live orders along the way and checked each report. Confirmed that QoreX did not appear for the Due Diligence order. | The agent started to require signed requests only after [an order with one](https://dashboard.qorechain.io/explorer/tx/0x5a02f974477a289708b1f6e5e8db797129af771b08fb38efdc5d22ccd553b35a) had been delivered, accepted and settled. |
| A live order was delayed after a supplier returned an error. | Did not stop once the payment was known to be safe. Asked for an explanation of the fix, approved it, and questioned whether it needed an indexer | While planning the fix, the AI measured the payment check and found a [bigger problem](#what-ai-got-wrong). The fix did not need an indexer. |

### Product

- **Chose the product.** The developer supplied reference projects and asked for research on ETHGlobal winners. They chose agent credit from three ideas, added sealed reports and signed owner orders from another, and set the core features and what could wait.
- **Set the scope.** They checked what was simulated, then chose to keep real screening data out of this version. It is listed under [What's next](README.md#whats-next).
- **Questioned the rules.** For example, they accepted the rule that *anyone* can end a defaulted loan only after questioning it.

### Architecture and engineering

- **Set the standards.** They required SOLID, DRY and ACID, a clean repository layout and separate test folders. They also asked early for the contracts to be verified. The explorer does not support this, so it became a [reproducible build check](README.md#verify-it-yourself).
- **Chose how the agents get their models.** They set the requirements: a fast, low-cost model with strict prompts. They questioned the first model host, had the agents use OpenRouter instead, and set up its account and budget.

### Testing what AI could not assume

- **Found how to use QoreX on the testnet.** The extension's testnet switch is hidden. The developer found it, and it is now in the project's documentation.
- **Used the product as each type of user.** They lent, bought and opened reports (including signed ones), reviewed them, and signed a live owner order in QoreX. This also exposed problems that automated tests missed ([examples below](#what-ai-got-wrong)).
- **Checked the result on real devices.** They found visual problems on a laptop at 150 % display scaling and on a phone, including problems that headless browser tests did not show.

### Design

- **Required design before code.** Screens were designed for desktop, tablet and phone, in light and dark mode for the app, before they were built. The developer later had this process turned into a reusable skill.
- **Set the look and feel.** They chose the monochrome style with one accent colour, the typeface and the logo. They found visual references and generated the illustrations in Gemini.
- **Set a quality bar.** They rejected designs that looked generic, had unnecessary text or were hard to read. This included cards, icons, dashboards, the landing page and its animations. Interface text had to be formal and plain.

### Control

- **Kept keys and accounts under their control.** The developer held their own wallet, and set up the accounts, domain and DNS records.
- **Decided when changes went live.** The agents needed the developer's approval for testnet rollouts, recorded attacks, deployments and merges. For larger work, approval could cover a whole batch. At times, the developer had the agents stop at a set point.

---

## Tools

| Tool | Used for |
|---|---|
| **Claude Code** (Claude Opus, Sonnet and Haiku) | Research, specs, plans, code, tests, reviews, debugging, deployment scripts and documentation |
| **Pencil** (pen.dev), edited by Claude Code through its MCP server | App and landing page designs ([`design/qredit.pen`](design/qredit.pen)) |
| **Gemini** | Illustrations, generated by the developer |
| **ElevenLabs** (a ready-made voice, Matilda) | Voice of the demo video, and the word times for its subtitles |

The developer and agents used no other AI tools for development or the video.

**The demo video.** The developer chose its style, opening and ending, voice and sounds. They recorded the screens, including the live order, reviewed the drafts and asked for changes to the sound. Claude Code wrote the script and the code for the animations, cuts, subtitles and sound mix, and checked the result. The video was rendered with HyperFrames and ffmpeg, which are not AI tools. Claude Code also used earshot, which makes sounds with code and no AI audio model. It made the sound for the dots that form the mascot. The music and other sound effects were downloaded from Pixabay; how they were made was not checked. The app screens are recordings of the live app. Their images were cropped, zoomed and highlighted, waiting times were shortened and labelled, and some parts were sped up, slowed down or held. No number, result or status was changed.

In development, Claude Code also followed reusable skills for planning, debugging and review, as well as the developer's own skills for frontend work and motion.

---

## Workflow

The developer chose the agent setup: a stronger model to coordinate, and smaller models to write code when the task suited them. **An agent that was unsure had to stop and ask the coordinator instead of guessing.** The coordinator asked the developer when the decision was theirs.

```mermaid
flowchart TB
    D([Developer]) -->|"goal, limits, approval"| S["Spec<br/>and plan"]
    S --> O["Coordinator<br/>Claude Opus"]
    O -->|"one task at a time"| I["Coding agent<br/>writes code and tests"]
    I -.->|"unsure: stop and ask"| O
    O -.->|"a product decision"| D
    I --> R["Review<br/>spec and code quality"]
    R -->|"findings"| F["Fix"]
    F -->|"review again if needed"| R
    R -->|"approved"| L["Checks<br/>tests, testnet, browser"]
    L -->|"problems"| F
    L --> M["Pull request<br/>merged with the developer's approval"]
```

1. **Research.** The AI read the event rules and the QoreChain documentation. Its notes are in the [documentation digest](docs/research/qorechain-docs-digest.md).
2. **Design.** The developer chose between ideas and approved the design before any code was written.
3. **Spikes.** Small testnet scripts tested the riskiest assumptions first. Some results contradicted the documentation ([spike results](engine/spikes/RESULTS.md)).
4. **Plans.** Larger parts were divided into tasks with the files to change, interfaces and tests. Smaller features and fixes, such as those on the landing page, were made directly with the developer.
5. **Build and review.** Coding agents built the planned tasks. A separate agent reviewed the main ones against the plan and for code quality. The coordinator checked some smaller tasks itself. Important findings were fixed, and many fixes were reviewed again.
6. **Final review.** Larger branches also had a whole-branch review, which found problems that task reviews had missed.
7. **Live checks.** Important behaviour was tested on the testnet and in the browser. Recorded testnet runs include the failures ([engine/RESULTS.md](engine/RESULTS.md)).

### Rules for the agents

[`CLAUDE.md`](CLAUDE.md) holds the rules for the whole repository, and larger folders have their own. The most important ones:

- **Use evidence.** "Works", "safe" and "done" need a test result, transaction hash or log from that session. Otherwise the agent must write "not proven yet".
- **Check QoreChain facts** against the installed package types and the documentation.
- **Stop and ask** when a test fails twice, an API differs from the plan, or an instruction is unclear.
- **Keep secrets out of git.**
- **Follow SOLID and DRY.** Backend writes with more than one step must be ACID. The developer set these standards.

---

## One task from start to finish

This example follows the task that lets a buyer order a report. An AI review found a problem **that could have made a user pay twice**.

| Step | What happened | Evidence |
|---|---|---|
| **1. Plan** | The task listed its files, interfaces, checks and designs. | [Plan 3b, Task 8](docs/superpowers/plans/2026-11-26-qredit-plan-3b-wallet-actions.md) |
| **2. Build** | The coding agent built the order flow. Its tests, typecheck, lint and build passed. It reported that a real paid order had **not** been tested yet, and that some tests had not been seen to fail first. | [`5047680`](https://github.com/AncungAulia/qredit/commit/5047680) |
| **3. Review** | The reviewer asked for changes. If a payment was sent but could not be confirmed, the app still offered **Try again**. Pressing it could pay a second time. | Commit message of [`e8d56e0`](https://github.com/AncungAulia/qredit/commit/e8d56e0) |
| **4. Failing tests** | Tests for this problem and the other findings were written first. **Thirteen of them failed.** | Commit message of [`e8d56e0`](https://github.com/AncungAulia/qredit/commit/e8d56e0) |
| **5. Fix** | If a payment may have been sent, the app shows its transaction and says where to check, with no retry. If it reverted or was never sent, the user can still try again. The fix is in the shared component, so lending, claims and refunds got it too. | [`ChainAction.tsx`](apps/fe/src/components/shared/ChainAction.tsx) · [tests](apps/fe/src/test/components/shared/ChainAction.test.tsx) |
| **6. Second review** | The fix was approved. All 426 web tests at that point passed. | Commit message of [`e8d56e0`](https://github.com/AncungAulia/qredit/commit/e8d56e0) (test result) |
| **7. Live check** | Later, the developer bought reports in the live app. The README shows one order, including both supplier payments. | [README: One live order](README.md#one-live-order-from-start-to-finish) |

The first tests had passed because they did not cover this case. The separate review caught it.

---

## What the AI reviewers caught

These findings came from AI reviews and were fixed before the work was treated as finished. The fixes are in the commit history.

| Area | What the review found | Fix |
|---|---|---|
| **Contract** | A role, such as the owner or the agent, could be listed as a supplier and receive supplier payments. | The vault rejects these addresses when it is created and when a supplier is added ([`bec43ee`](https://github.com/AncungAulia/qredit/commit/bec43ee)). More tests cover deadlines, replay, the split and the invariants ([`58468fa`](https://github.com/AncungAulia/qredit/commit/58468fa)). |
| **Payments (app)** | **Try again** could pay twice if a sent payment was not confirmed. | No retry when a payment may have been sent ([`e8d56e0`](https://github.com/AncungAulia/qredit/commit/e8d56e0)) |
| **Payments (agent)** | The agent could pay a supplier twice if that supplier had not reported the first payment yet. | The agent checks payments on chain before it pays again ([`f6f1511`](https://github.com/AncungAulia/qredit/commit/f6f1511)) |
| **Payments (agent)** | An unconfirmed payment made the agent decline the order, even though the payment might still go through. | The agent tries the order again and checks the chain first ([`1ab37ac`](https://github.com/AncungAulia/qredit/commit/1ab37ac)) |
| **Faucet** | A failed grant could be cancelled after its transaction was sent. | A grant is cancelled only if nothing was sent. A daily limit was added ([`860835e`](https://github.com/AncungAulia/qredit/commit/860835e)). |
| **Backend security** | A client could change the IP address used for rate limits. Public routes also needed size and request limits. | The address comes from the trusted proxy, and body and rate limits were added ([`5bddfbc`](https://github.com/AncungAulia/qredit/commit/5bddfbc)). Once hosted, the limit was tested with spoofed headers ([hosting notes](docs/hosting.md#known-issues)). |
| **Web security** | Encoded paths such as `%252e%252e` could get past the chain proxy's allowlist. | The proxy refuses unsafe segments, with a test for each bypass ([`1b4fc5f`](https://github.com/AncungAulia/qredit/commit/1b4fc5f)) |
| **Operator windows** | Old and new vaults shared operator accounts, so a window also listed the old vault. | Windows cover only v2 vaults ([`4f77b2e`](https://github.com/AncungAulia/qredit/commit/4f77b2e)) |
| **Report check (app)** | A report with a service name such as `constructor` made the report parser fail before the signature check, so **Reject** stayed disabled. | Only the report's own service names are read ([`15e99b3`](https://github.com/AncungAulia/qredit/commit/15e99b3)) |
| **Report decision (app)** | An **Accept** that was waiting could be sent after its page had closed, even if the report was then found to be invalid. | It is not sent once its page has closed ([`f5a6f0e`](https://github.com/AncungAulia/qredit/commit/f5a6f0e)) |
| **Agent settings** | The deploy script would send `export REQUIRE_SIGNED_REQUESTS=true` to the agent as `false`, without a warning. | The deploy script reads these lines, as Bun does ([`bf0bb9d`](https://github.com/AncungAulia/qredit/commit/bf0bb9d)) |

The reviews also led to smaller fixes, such as showing Accept and Reject only to the buyer ([`b281f7b`](https://github.com/AncungAulia/qredit/commit/b281f7b)).

---

## What AI generated

- The Solidity contracts and their unit, fuzz and invariant tests.
- The backend, agent runner, simulated suppliers and owner CLI.
- The web app and landing page, including their tests and animations.
- The Pencil designs and most of the interface text, following the developer's direction and corrections.
- The specs, plans, threat model, deployment scripts, README, [JUDGE.md](JUDGE.md) and the draft of this page.
- The illustrations, with Gemini.
- The script, animations and edit of the demo video, and its voice, with ElevenLabs.

---

## What AI got wrong

Passing tests and AI reviews did not catch everything.

| Mistake | How it was found | What changed |
|---|---|---|
| Payment checks used EVM logs, but payments relayed through `MsgExecuteEVM` emit none. | A live order's payment went through, but the supplier could not see it. A second payment made while debugging had the same result. | Payments are read from the transaction index ([engine/RESULTS.md](engine/RESULTS.md)) |
| The agent could not read recipient cards sent as JSON text. | The first live order failed. | [`c5f7894`](https://github.com/AncungAulia/qredit/commit/c5f7894) |
| Declining an order tried to sign through the node. | A live decline failed. | [`dee5987`](https://github.com/AncungAulia/qredit/commit/dee5987) |
| **Three of the four operator accounts ran out of gas.** Their windows closed while the sites and health check still responded. The relayer and treasury were also too low to do their work. | The AI checked live balances before updating the README. | The developer added funds, and the [hosting notes](docs/hosting.md#gas) now cover gas |
| The check on AI text refused a correct "no match" because it contains "match". | The developer's order on the live app. The report used the verdict and findings from code instead. | Tests cover both verdicts ([`e2081e6`](https://github.com/AncungAulia/qredit/commit/e2081e6)), and the next live order used the AI text |
| After the buyer accepted a report, its status could take up to 15 seconds longer to appear. | The developer noticed the delay in the live app. | [`411c853`](https://github.com/AncungAulia/qredit/commit/411c853) |
| A dialog showed through behind its confirmation, and a heading's shadow was cut into boxes. | The developer saw both on screen. | [`77be17b`](https://github.com/AncungAulia/qredit/commit/77be17b), [`173851d`](https://github.com/AncungAulia/qredit/commit/173851d) |
| Adding a site broke the backend image builds, twice. | The first time, in a whole-branch review. The second time, when a deployment failed. | [`4c6c3bd`](https://github.com/AncungAulia/qredit/commit/4c6c3bd), [`f980e93`](https://github.com/AncungAulia/qredit/commit/f980e93) |
| Landing page images said a loan was repaid, and showed funds raised for one that had none. | The AI compared them with the chain while preparing the project cover. | The images were corrected. They no longer show loan progress. |
| The README named the wrong key as able to pause a vault. | The AI checked the README against the contract when rewriting it. | The README now names the operator key |
| **Payment checks read a vault's whole history.** One check took 15.9 seconds and grew by about 10 seconds a day. At that rate, orders could have stopped working. | A live order was delayed for 15 minutes after one chain read failed. The AI measured the check before fixing it. | The check starts near the order and tries failed reads again. Three checks of recent orders took 1.9 to 2.8 seconds; two checks of the oldest, settled orders took 12 to 17 seconds ([`362e919`](https://github.com/AncungAulia/qredit/commit/362e919)). A later live order with two suppliers worked. |
| The app said that a payment was released or held only until delivery. It is held until the buyer accepts the report, or the review ends without a rejection. | The AI noticed the wrong text in the developer's screenshot of a live order and found a second one. Its first search missed two more, which it found while preparing the demo video. | [`f2fc6c4`](https://github.com/AncungAulia/qredit/commit/f2fc6c4), [`c7493af`](https://github.com/AncungAulia/qredit/commit/c7493af), [`1922a8a`](https://github.com/AncungAulia/qredit/commit/1922a8a) |
| After **Accept**, the link to the transaction could stay missing until the page was reloaded. | The developer noticed it in the live app. | The app looks again every 3 seconds, up to 20 reads, and when the page is opened again ([`074b848`](https://github.com/AncungAulia/qredit/commit/074b848)) |
| The hovered corner of a landing page card rose instead of moving in, and the logo inside a sentence was too high. | The developer saw both on screen. | [`3c890de`](https://github.com/AncungAulia/qredit/commit/3c890de), [`e521ff9`](https://github.com/AncungAulia/qredit/commit/e521ff9) |
| A thin line appeared beside the browser tab icon. | The developer saw it. The AI could not reproduce it or find the exact cause. | Four versions were compared in a real browser tab, and the one without the line was used |

Some limits cannot be fully fixed. For example, the vault cannot tell whether a supplier is secretly controlled by the owner. These limits are in the [threat model](docs/threat-model.md).

---

## How the work was checked

| Check | What it covers |
|---|---|
| **Automated tests** | 1,947 passing tests across the contracts, shared code, backend, agents and both sites ([commands](README.md#run-the-tests)). Many fixes began with a failing test. |
| **Fuzz and invariant tests** | Random actions check that the vault's accounts stay correct ([`sc/test`](sc/test)). |
| **AI review** | Separate agents reviewed the main tasks, and whole branches for larger work. |
| **Testnet spikes** | Risky assumptions were tested before the product depended on them ([spike results](engine/spikes/RESULTS.md)). |
| **Live signatures** | Signed reports from all three businesses that take orders, signed requests at two of them (Due Diligence and [Counterparty Check](https://dashboard.qorechain.io/explorer/tx/0x5a02f974477a289708b1f6e5e8db797129af771b08fb38efdc5d22ccd553b35a)), and a declined unsigned request ([receipts](README.md#one-live-order-from-start-to-finish)). |
| **Live runs** | Recorded tests cover deliveries, declined orders, a prompt injection, and recovery after the agent was stopped partway through an order ([engine/RESULTS.md](engine/RESULTS.md)). |
| **Attack attempts** | Eight attempts on the v2 vaults. Seven reverted; the chain refused one before it reached a block ([receipts](README.md#attacks-that-were-refused)). An attack shows a transaction only if one was recorded. |
| **Reproducible build** | A clean checkout reproduced the deployed factory's code hash ([check 8](README.md#verify-it-yourself)). |
| **Developer testing** | Real use of the live app, QoreX, a laptop and a phone. |

The contracts have not been audited by a third party.

---

## Check it yourself

In a clone with its full history, the first two commands count the commits, without merges, and those that credit Claude. The third lists the commits with the models they credit. The total counts will grow with new commits.

```bash
git rev-list --count --no-merges HEAD
git log --no-merges --format='%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)' | grep -c Claude
git log --no-merges --format='%h %s | %(trailers:key=Co-Authored-By,valueonly,separator=%x2C)'
```

`Co-Authored-By` shows that AI was used, but not exactly which model did each part. Most commits name Opus, even though smaller models also wrote code.

To see the double-payment fix and its tests:

```bash
git show e8d56e0
```

The agents' working notes are not in the repository because they include operational details. The review findings above were checked against those notes and the linked commits.
