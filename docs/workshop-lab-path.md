# Workshop lab path — create-zcash-app

> Status: supported stack **pinned to `create-zcash-app` / `zcash-dev` 0.1.0-alpha.9**
> (current release as of 2026-12-17). Resolves issue #6. Source of truth:
> [Ultra-Tech-code/create-zcash-app](https://github.com/Ultra-Tech-code/create-zcash-app)
> — `docs/src/ch02-quickstart.md`, `CHANGELOG.md`, `KNOWN_ISSUES.md`.

This is the reproducible lab path the workshop teaches. It replaces the old
Zallet JSON-RPC / `zcash-devtool` lessons. Everything here runs on a **local
regtest devnet** — no real or testnet funds — and the evidence each learner
submits is listed per checkpoint.

The path uses the **`zcash-dev` CLI**, not the raw `@zcash-app/sdk` function
signatures. That is deliberate: two SDK-level signatures are still unresolved
(see *Open questions* below), and the CLI gives a stable, scriptable surface
that avoids them while exercising the same engine.

---

## 1. Supported version and stack

| Piece | Pin |
| --- | --- |
| Scaffolder / CLI | `create-zcash-app` + `zcash-dev` **0.1.0-alpha.9** |
| SDK | `@zcash-app/sdk` + `@zcash-app/core` **0.1.0-alpha.9** (native napi-rs core) |
| Wallet DB | `zcash_client_sqlite` 0.23.0 |
| Local node | Zebra **7.3.0** + lightwalletd, via Docker Compose (regtest/local only) |
| Network for labs | **regtest** (NU6.3 + NU7 active from block 2) |
| Runtime | Node.js v20 or v22 LTS · pnpm v9 or v11 · Docker + Docker Compose |

> The Zebra 7.3.0 pin is for regtest/local stacks only — it is **not** a mainnet
> node recommendation (the mainnet Zebra 7.x support window has ended). Pin the
> version in each cohort and re-run this path on any SDK bump before a workshop
> (see the create-zcash-app version contract in the V3 spec).

---

## 2. Prerequisites

```bash
node --version    # v20.x or v22.x
pnpm --version    # v9.x or v11.x
docker --version  # Docker Compose required
```

---

## 3. The reproducible regtest path

Five checkpoints: **setup → identity → funding → detection → send.** Each lists
the command, the output to expect (trimmed), and the evidence the learner
submits on the platform.

### Checkpoint 1 — Setup

```bash
npx create-zcash-app my-shielded-app --network regtest --regtest-stack lightwalletd --key-source generate
cd my-shielded-app
pnpm install
npx zcash-dev regtest up --stack lightwalletd
```

`regtest up` configures `zebra.toml` with the Account 0 miner address, starts
the Zebra + lightwalletd containers, and mines 110 blocks (coinbase maturity).
Verify:

```bash
docker ps --format '{{.Names}} {{.Image}}'
# zcash-regtest-lightwalletd-zebra-1  zfnd/zebra:7.3.0
# zcash-regtest-lightwalletd-lightwalletd-1  electriccoinco/lightwalletd
```

**Evidence:** the `docker ps` line showing `zfnd/zebra:7.3.0` running.

### Checkpoint 2 — Identity

```bash
npx zcash-dev address
```

```text
--- Configured Account Address ---
Network:          regtest
Account Index:    0
Unified Address:  uregtest1z…
Transparent:      tmP…
```

**Evidence:** the learner's own regtest Unified Address.

### Checkpoint 3 — Funding

```bash
npx zcash-dev fund <YOUR_UA> 5.0
npx zcash-dev mine 1
```

`fund` sends 5 ZEC from the miner account and prints a txid and a
`GetTreeState` anchor verification; `mine 1` confirms it.

```text
✅ Funded successfully via LIGHTWALLETD stack!
Amount:    5.0 ZEC (500000000 zatoshis)
Txid:      f82252b1…
```

**Evidence:** the funding **txid**.

### Checkpoint 4 — Detection

```bash
npx zcash-dev balance
```

```text
--- Account Balance ---
Network:     regtest
Total:       5.00000000 ZEC (500000000 zatoshis)
Ironwood:    5.00000000 ZEC
Confirmed:   5.00000000 ZEC
Pending:     0.00000000 ZEC
```

**Evidence:** the balance block showing 5 ZEC **Confirmed** in the Ironwood pool.

### Checkpoint 5 — Send

Always dry-run first (computes the ZIP-317 fee, broadcasts nothing):

```bash
npx zcash-dev send --to <RECIPIENT_UA> --amount 0.1 --memo "Coffee payment"
```

```text
=== Transaction Dry Run ===
Fee:    0.00010000 ZEC (10000 zatoshis) [estimated (ZIP-317, 2 outputs assumed)]
Status: DRY RUN ONLY — transaction was NOT broadcast.
```

Then broadcast with `--yes`, confirm, and re-check:

```bash
npx zcash-dev send --to <RECIPIENT_UA> --amount 0.1 --memo "Coffee payment" --yes
npx zcash-dev mine 1
npx zcash-dev balance
```

```text
✅ Transaction broadcast successfully!
Txid:   3825ae0c…
Fee:    0.00010000 ZEC (10000 zatoshis)
```

**Evidence:** the broadcast **txid** and the post-send balance (`4.99990000 ZEC`).

---

## 4. Testnet and mainnet — current limitations

**Do not run the send checkpoint on public testnet right now.** NU8 (v7
transactions) is not yet supported by the SDK, and NU8 is already active on
public testnet (and activates on mainnet at block 3,685,000, ~2026-12-17
03:22 UTC). On any NU8-active network, **`send()` and the chain-identity check
fail closed with a consensus-branch error**; only sync and read-only use work.
Until the SDK ships NU8 support, the send path is **regtest-only**.

Other limits to state plainly in the workshop:

- **Faucet needs an explicit URL.** `dev.faucet` / `zcash-dev faucet` no longer
  defaults to a local URL — pass `ztapUrl` or set `ZCASH_FAUCET_URL`.
- **No recorded live mainnet read-only checks**, and the **testnet first-sync
  duration is not benchmarked** — don't promise sync times.
- **Custom wallet boundary (`transaction.rs`) has not had an independent
  security review** — regtest learning only; never move real funds.
- **Zaino stack is experimental** (unreleased branch, regtest-only, plaintext
  gRPC, ~525 s first build). Teach the **lightwalletd** stack by default.

---

## 5. Not available yet — mark as unavailable in lessons

These are explicitly out of scope until implemented upstream; lessons must say
so rather than imply they work:

- **ZIP-318 value-pool migration** (Orchard → Ironwood) — runtime untested;
  regtest activates NU6.3 + NU7 at block 2 and can't hold a pre-activation
  Orchard note.
- **`reset` / `faucet` as turnkey helpers** — faucet requires an explicit URL
  (above); treat as not-plug-and-play.
- **Browser / WASM / WASI build** — no WASI target builds (halo2 multicore,
  tokio, libsqlite3-sys).
- **grpc-web transport** — not available; the labs use native gRPC via the
  local stack.
- **Framework adapters** (drop-in Next.js/Express helpers beyond the scaffolded
  template) — not shipped.

---

## 6. Open questions for the SDK maintainers (do not teach yet)

Per issue #6, two `@zcash-app/sdk` signatures are unresolved and must be
confirmed with the maintainers (BlackAdam / Skinny) **before** any lesson
teaches them directly. Both are still present at alpha.9 (`packages/sdk/src/send.ts`):

1. **Amount type — `amount: bigint | number`.** Teaching material needs one
   rule: are amounts zatoshis as `bigint`, ZEC as `number`, or both accepted
   with a documented coercion? Mixed types invite rounding bugs. Until settled,
   the workshop uses the CLI's `--amount <ZEC decimal>`, which is unambiguous.
2. **`spendingKeyBytes` custody.** `send()` accepts an optional
   `spendingKeyBytes?: Buffer` spend path alongside a wallet handle. Handing a
   raw spending key to a function is a custody footgun for beginners; the
   workshop must not demonstrate it until the maintainers confirm the intended,
   safe calling convention. The CLI keeps the key in `.env.local` and never
   exposes this parameter.

Until both are resolved, lessons teach the **`zcash-dev` CLI** surface only.

---

## 7. How this maps to the platform

- The Stage-2 send lab (`lab-02`, "Shielded Transaction Sender") is the home for
  checkpoints 3–5; checkpoints 1–2 belong to the Stage-2 setup lesson.
- Lab submission evidence is no longer just a URL + notes: students submit the
  **funding txid, the confirmed-balance block, and the broadcast txid** from
  checkpoints 3–5, plus their repo link. These are reproducible on any grader's
  regtest.
- Pin alpha.9 in the cohort and re-run this whole path on any SDK bump before
  the workshop opens (freeze window from the version contract).
