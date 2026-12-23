// Curriculum outline — the single source of truth for the programme's structure:
// stages → modules (one or two per week) → lessons, plus the lab that closes a module.
//
// This file is deliberately light (no lesson bodies) so pages like /learn and
// /dashboard can import it freely. Lesson bodies live in ./content/<module>.ts
// and are loaded on demand by the lesson reader (see ./content/index.ts).

export interface LabMeta {
  id: string
  title: string
  xp: number
  objective: string
  steps: string[]
  deliverables: string[]
  acceptedEvidence: string
  reviewCriteria: string[]
  lessonId: string
  workshopCheckpoint: string
}

export interface LessonMeta {
  id: string
  stage: string
  week: number
  module: string // key of the module this lesson belongs to
  title: string
  type: 'lesson' | 'lab'
  xp: number
  duration: number // minutes
  next?: string
  prev?: string
}

export interface ModuleOutline {
  key: string
  stage: string
  week: number
  title: string
  lessons: LessonMeta[]
  lab: LabMeta | null
}

type LessonSeed = [id: string, title: string, duration: number, xp: number]

function lab(
  id: string,
  title: string,
  xp: number,
  objective: string,
  steps: string[],
  deliverables: string[],
  acceptedEvidence: string,
  reviewCriteria: string[],
  lessonId: string,
  workshopCheckpoint: string,
): LabMeta {
  return { id, title, xp, objective, steps, deliverables, acceptedEvidence, reviewCriteria, lessonId, workshopCheckpoint }
}

function mod(
  key: string, stage: string, week: number, title: string,
  lessons: LessonSeed[], lab: LabMeta | null,
): ModuleOutline {
  return {
    key, stage, week, title, lab,
    lessons: lessons.map(([id, lessonTitle, duration, xp]) => ({
      id, stage, week, module: key, title: lessonTitle, type: 'lesson' as const, xp, duration,
    })),
  }
}

// Modules are listed in reading order. Lesson ids are stable keys used by
// lesson_progress rows, so never renumber them — add new ids instead.
export const MODULES: ModuleOutline[] = [
  // ── Stage 00 · Blockchain Fundamentals ────────────────────────────────────
  mod('s00-w1', '00', 1, 'Getting Started', [
    ['l-00-01', 'What is a Blockchain?', 12, 50],
    ['l-00-02', 'Distributed Ledgers vs Traditional Databases', 10, 50],
    ['l-00-03', 'Cryptographic Hash Functions', 15, 75],
    ['l-00-04', 'Digital Signatures & Public Key Cryptography', 18, 75],
    ['l-00-05', 'Merkle Trees', 12, 50],
  ], lab('lab-00', 'Blockchain Visualiser', 200,
    'Build a small browser or command-line visualiser that shows how blocks link together and how tampering changes the chain.',
    ['Represent each block with its index, data, previous hash, and current hash.', 'Link several blocks, then edit an earlier block and show which later links no longer validate.'],
    ['Runnable source code and a README with setup and run steps.', 'A short example or screenshot showing the chain before and after a block is changed.'],
    'A public Git repository or live demo URL. You can also link to screenshots or source files hosted with the project; put the evidence URL in the submission link or notes.',
    ['Each block hash is derived from its contents.', 'The next block stores the previous block hash.', 'Changing an earlier block is visibly detected by validation.'],
    'l-00-05', 'Hash and link two adjacent blocks, then change one input and confirm the later block fails validation.')),

  mod('s00-w2', '00', 2, 'Blockchain Fundamentals', [
    ['l-00-06', 'How Blocks Are Mined', 14, 50],
    ['l-00-07', 'Proof of Work vs Proof of Stake', 16, 75],
    ['l-00-08', 'Consensus Mechanisms', 13, 50],
    ['l-00-09', 'UTXO vs Account Model', 15, 75],
    ['l-00-10', 'Transactions & Mempool', 12, 50],
    ['l-00-11', 'Wallets & Key Derivation (BIP-32/39/44)', 20, 100],
  ], null),

  // ── Stage 01 · Understand Zcash ───────────────────────────────────────────
  mod('s01-w3', '01', 3, 'Understanding Zcash', [
    ['l-01-01', 'Why Privacy Matters in Crypto', 12, 50],
    ['l-01-02', 'Zcash History & the Ceremony', 15, 50],
    ['l-01-03', 'Transparent vs Shielded Pools', 18, 75],
    ['l-01-04', 'zk-SNARKs in Plain English', 20, 100],
    ['l-01-05', 'The Sapling Protocol', 16, 75],
    ['l-01-06', 'Ironwood & Halo2 (Post-NU6.3)', 18, 75],
    ['l-01-07', 'Unified Addresses Explained', 14, 75],
  ], lab('lab-01', 'Unified Address Explorer', 200,
    'Build a tool that parses a Unified Address and explains which receivers it contains without exposing private wallet material.',
    ['Accept a Unified Address as input and validate its encoding and checksum.', 'Display each supported receiver type and clearly identify any unsupported receiver.', 'Include at least one valid test vector and one invalid input.'],
    ['Runnable source code and a README with setup and run steps.', 'Example output for valid and invalid addresses.'],
    'A public Git repository or deployed demo URL. Screenshots with the example inputs and output may be linked from the project or included in the notes as a shareable URL.',
    ['Valid inputs are parsed according to the Unified Address format.', 'Invalid encodings and checksums produce a clear error.', 'The interface labels receiver types accurately and does not ask for a seed phrase.'],
    'l-01-07', 'Run the explorer against a valid Unified Address and an invalid string; verify receivers are labeled and invalid input is rejected.')),

  mod('s01-w4', '01', 4, 'Zcash Deep Dive', [
    ['l-01-08', 'ZIPs — How Zcash Improves Itself', 12, 50],
    ['l-01-09', 'The Zcash Development Fund', 10, 50],
    ['l-01-10', 'Governance & Zcash Community', 12, 50],
    ['l-01-11', 'Zcash Full Nodes: Zebra & the Z3 Stack', 16, 75],
    ['l-01-12', 'Indexing with Zaino', 14, 75],
    ['l-01-13', 'Light Client Protocol', 15, 75],
    ['l-01-14', 'Zcash Ecosystem Map', 10, 50],
  ], lab('lab-06', 'Viewing Keys & Encrypted Memo App', 250,
    'Create a watch-only demo that detects incoming shielded activity and displays memos using viewing-key access.',
    ['Run the demo on regtest or another non-production environment.', 'Import only the viewing key needed for observation.', 'Show detected incoming activity and any memo the wallet can decrypt.'],
    ['Runnable source code and a README describing the network and setup.', 'A sample screen or log showing a detected transaction and memo handling.'],
    'A public Git repository or demo URL. For private work, provide a shareable link to screenshots or logs in the notes; redact keys and addresses that should remain private.',
    ['The demo uses a viewing key rather than a spending key or seed phrase.', 'It distinguishes unavailable memo data from an empty memo.', 'Setup steps use a non-production network and are reproducible.'],
    'l-01-05', 'On regtest, observe one incoming shielded payment with a viewing key and confirm no spending secret is required.')),

  // ── Stage 02 · Build with Zcash ───────────────────────────────────────────
  mod('s02-w5', '02', 5, 'Build with Zcash', [
    ['l-02-01', 'Zcash SDK Overview: Rust Crates and RPC from TypeScript', 14, 75],
    ['l-02-02', 'Setting Up Your Dev Environment', 20, 100],
    ['l-02-03', 'Sending Your First Ironwood Transaction', 25, 150],
    ['l-02-04', 'Reading Blockchain State via RPC', 18, 100],
    ['l-02-05', 'ZIP-321: Payment URIs', 12, 75],
    ['l-02-06', 'ZIP 315: Confirmations, Balances and Transaction Status', 10, 75],
  ], lab('lab-02', 'Shielded Transaction Sender', 300,
    'Build a command-line tool that validates a payment request, creates a shielded testnet transaction, and reports its transaction ID.',
    ['Parse a ZIP 321 payment URI and reject malformed requests before contacting the wallet.', 'Send the payment using a testnet wallet or the method demonstrated in the lesson.', 'Report the returned transaction ID and how to check its status.'],
    ['Runnable source code and a README with wallet and testnet setup.', 'A sample valid request, an invalid request, and a redacted successful result.'],
    'A public Git repository or demo URL. Include command output in the notes; never submit seed phrases, private keys, or wallet files.',
    ['Invalid payment requests are rejected with an actionable message.', 'The workflow uses testnet and does not expose wallet secrets.', 'The result includes a transaction ID or clearly reports why sending failed.'],
    'l-02-03', 'Use the lesson’s testnet flow to send one small shielded payment and record the transaction ID without sharing wallet secrets.')),

  mod('s02-w6a', '02', 6, 'Real-World Apps', [
    ['l-02-07', 'Building a Payment Gateway', 25, 150],
    ['l-02-08', 'Wallet Sync & Block Scanning', 20, 100],
    ['l-02-09', 'Memo Fields & Encrypted Messages', 15, 75],
    ['l-02-10', 'Error Handling in Zcash Apps', 12, 75],
    ['l-02-11', 'Testing with Testnet & Regtest', 16, 100],
    ['l-02-12', 'Security Best Practices', 14, 75],
    ['l-02-13', 'Performance & Bandwidth Optimization', 12, 75],
    ['l-02-14', 'Deploying to Production', 18, 100],
  ], lab('lab-03', 'Payment Gateway MVP', 300,
    'Build a merchant payment flow that creates ZIP 321 payment requests and tracks their confirmation state.',
    ['Create a payment request with an amount, recipient, and memo.', 'Show the request to a payer and accept or simulate a payment on testnet.', 'Display pending, confirmed, and failed states from wallet or node responses.'],
    ['Runnable source code and a README with setup instructions.', 'A short walkthrough or screenshots covering request creation and status updates.'],
    'A public Git repository or deployed demo URL, plus screenshots or testnet transaction IDs in the notes when available.',
    ['Payment requests follow ZIP 321 and invalid requests are rejected.', 'The UI does not mark a payment complete before the node or wallet confirms it.', 'Configuration avoids publishing credentials or private wallet data.'],
    'l-02-07', 'Create a ZIP 321 request and demonstrate how the app reflects the payment’s pending and confirmed states.')),

  mod('s02-w6b', '02', 6, 'Advanced Patterns', [
    ['l-02-15', 'FROST Threshold Signatures — Protocol Overview', 18, 100],
    ['l-02-16', 'Key Generation & DKG with ZF FROST', 22, 125],
    ['l-02-17', 'Round 1 & 2: Signing Rounds', 20, 125],
    ['l-02-18', 'Aggregate & Verify: the FROST Combiner', 16, 100],
    ['l-02-19', 'Multisig Treasury Patterns', 14, 75],
  ], lab('lab-07', 'FROST Multisig Treasury', 350,
    'Demonstrate a threshold signing flow for a shared testnet or regtest treasury using the FROST tools from the course.',
    ['Document the participant threshold and the test environment.', 'Run key generation and a signing session with the required threshold of participants.', 'Verify the aggregate signature and record the resulting transaction or signed message.'],
    ['Runnable source code or reproducible command transcript.', 'A README describing participants, threshold, setup, and verification.'],
    'A public Git repository or sanitized transcript/screenshots in the notes. Never include secret shares or private keys.',
    ['The configured threshold is clear and fewer than the threshold cannot complete signing.', 'The final signature is verified by the documented procedure.', 'The example uses test funds and keeps secret shares out of the submission.'],
    'l-02-18', 'Complete a signing round with the configured threshold, then verify the aggregate signature from the public transcript.')),

  // ── Stage 03 · Contribute to Zcash ────────────────────────────────────────
  mod('s03-w7a', '03', 7, 'Contribute to Zcash', [
    ['l-03-01', 'How Zcash Is Developed (Open Source)', 12, 75],
    ['l-03-02', 'Reading the Zebra Codebase', 20, 100],
    ['l-03-03', 'Running a Zebra Node', 25, 150],
    ['l-03-04', 'Finding Good First Issues', 10, 50],
    ['l-03-05', 'Writing a ZIP Proposal', 18, 100],
    ['l-03-06', 'Rust for Zcash Contributors', 20, 100],
    ['l-03-07', 'Code Review Culture in Zcash', 12, 75],
  ], lab('lab-04', 'Zebra Node Deployment', 400,
    'Deploy a Zebra node with the Z3 stack and demonstrate that it is running and synchronized on testnet.',
    ['Follow the course setup to start the Z3 services with the testnet profile.', 'Wait for Zebra to report a healthy, synchronized node.', 'Record the health check and the RPC endpoint configuration with credentials removed.'],
    ['A README or deployment notes with the commands and configuration used.', 'Health-check output showing the node network and sync state.'],
    'A public Git repository or a shareable link to sanitized deployment logs and screenshots in the notes. Do not expose RPC credentials or publicize an unprotected RPC endpoint.',
    ['The node is configured for testnet, not mainnet.', 'The health check identifies the expected network and a synced block height.', 'The submission explains how to reproduce the deployment.'],
    'l-03-03', 'Start Zebra on testnet and capture a health check that identifies the network and current sync height.')),

  mod('s03-w7b', '03', 7, 'Indexing & Infrastructure', [
    ['l-03-15', 'Post-zcashd Infrastructure: Zaino Architecture', 16, 100],
    ['l-03-16', 'Running Zaino with Docker Compose (Z3 Stack)', 24, 150],
    ['l-03-17', 'gRPC & lightwalletd-Compatible APIs', 18, 100],
    ['l-03-18', 'Indexing Shielded Transactions with Zaino', 20, 125],
    ['l-03-19', 'Building a Block Explorer Backend', 16, 100],
  ], lab('lab-08', 'Zaino-Powered Block Explorer', 400,
    'Build a small block explorer backend that reads chain data from Zaino and describes shielded activity accurately.',
    ['Start the Z3 stack and enable the Zaino indexer profile on regtest.', 'Call Zaino’s documented gRPC or JSON-RPC methods for blocks and transactions.', 'Show a block or transaction view and document how the app handles reorgs and unavailable shielded details.'],
    ['Runnable source code and a README with Z3/Zaino setup and run steps.', 'Example output from a block query and transaction view.'],
    'A public Git repository or a demo URL with sanitized command output in the notes.',
    ['The explorer calls documented endpoints and reports errors clearly.', 'It does not claim to reveal shielded amounts or data that the protocol does not expose.', 'The README explains what data is refreshed after a reorg.'],
    'l-03-19', 'Query a regtest block through Zaino and verify the explorer distinguishes public fields from shielded data it cannot reveal.')),

  mod('s03-w8', '03', 8, 'Ship & Graduate', [
    ['l-03-08', 'Zcash Community Grants (ZCG) — Funding Your Project', 14, 75],
    ['l-03-09', 'Writing a Grant Proposal', 18, 100],
    ['l-03-10', 'Demo Day: Presenting Your Project', 15, 100],
    ['l-03-11', 'Building in Public on X & GitHub', 10, 50],
    ['l-03-12', 'Mentoring the Next Cohort', 12, 75],
    ['l-03-13', 'The Road Ahead: Your Zcash Journey', 10, 50],
    ['l-03-14', 'Graduation & Alumni Network', 8, 50],
  ], lab('lab-05', 'Open Source Contribution', 400,
    'Make a focused contribution to an active Zcash open-source project and take it through maintainer review.',
    ['Choose a beginner-sized issue and check that it is not already being worked on.', 'Discuss or claim the issue as the project requests, then implement the change.', 'Open a pull request and respond to review feedback.'],
    ['A link to the issue and pull request.', 'A short summary of the change and any follow-up requested by maintainers.'],
    'The public issue and pull request URLs. If the project uses a private review, ask a mentor how to provide evidence safely.',
    ['The change addresses the linked issue and follows the project’s contribution guide.', 'The pull request includes enough context for review and reports relevant checks.', 'Review feedback and the current PR status are accurately described.'],
    'l-03-07', 'Open the selected project’s contribution guide, then link the issue and pull request you used for this contribution.')),
]

// ── Derived lookups ─────────────────────────────────────────────────────────

// Every lesson in reading order, with prev/next wired across module boundaries
export const ALL_LESSON_META: LessonMeta[] = MODULES.flatMap(m => m.lessons)

ALL_LESSON_META.forEach((lesson, i) => {
  if (i > 0) lesson.prev = ALL_LESSON_META[i - 1].id
  if (i < ALL_LESSON_META.length - 1) lesson.next = ALL_LESSON_META[i + 1].id
})

export const LESSON_META_MAP = new Map<string, LessonMeta>(
  ALL_LESSON_META.map(l => [l.id, l]),
)

export const MODULE_MAP = new Map<string, ModuleOutline>(MODULES.map(m => [m.key, m]))

export const STAGE_IDS = ['00', '01', '02', '03'] as const

export const STAGE_MODULES: Record<string, ModuleOutline[]> = Object.fromEntries(
  STAGE_IDS.map(id => [id, MODULES.filter(m => m.stage === id)]),
)

// Ordered lesson ids per stage
export const STAGE_LESSON_IDS: Record<string, string[]> = Object.fromEntries(
  STAGE_IDS.map(id => [id, ALL_LESSON_META.filter(l => l.stage === id).map(l => l.id)]),
)

export const ALL_LABS: (LabMeta & { stage: string; week: number; module: string })[] = MODULES
  .filter(m => m.lab)
  .map(m => ({ ...m.lab!, stage: m.stage, week: m.week, module: m.key }))

export const TOTAL_WEEKS = 8
export const TOTAL_LESSONS = ALL_LESSON_META.length
export const TOTAL_LABS = ALL_LABS.length
export const TOTAL_XP =
  ALL_LESSON_META.reduce((n, l) => n + l.xp, 0) + ALL_LABS.reduce((n, l) => n + l.xp, 0)
