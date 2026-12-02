# Docket Loom

Docket Loom turns public consultation preparation into a verifiable internal handoff. An organizer seals an exact draft with SHA-256 and assigns a separate reviewer. The reviewer verifies the official comment dates through GenLayer and approves the matching draft. The organizer can only issue the handoff once the contract independently rechecks the dates. An issued dossier can be downloaded as JSON and checked by ID.

[Open the consultation desk](https://chongqianli7.github.io/docket-loom-genlayer/) · [Script-signed evidence](evidence/script.json) · [Official lint output](evidence/lint.txt)

## Workflow

| Actor | Action | Result |
| --- | --- | --- |
| Organizer | Register a Federal Register document, reviewer and SHA-256 digest | PROPOSED |
| Assigned reviewer | Verify the published comment window | READY or HELD |
| Assigned reviewer | Approve the exact draft by entering the same text | APPROVED |
| Organizer | Recheck the unchanged official window and issue | ISSUED or HELD |
| Visitor | Read a finalized dossier and download an issued handoff | Verifiable internal receipt |

Draft text stays off chain. Anyone with the original text can recompute its UTF-8 SHA-256 and check the handoff. Dossier states are public. This workflow does not submit a public comment. The team rule closes internal processing at the start of the published closing date in UTC.

## Consensus and failure handling

`inspect` and `issue` independently fetch a fixed Federal Register API endpoint through GenVM's nondeterministic web interface. The strict equivalence principle requires validators to reproduce the exact normalized document dates or the same explicit absent-record result. A missing window or a changed window prevents issuance. Upstream server failures abort the operation without advancing the dossier. Permissions, digest equality and cutoff are contract rules. HELD and ISSUED are terminal. A new dossier can be created when facts or drafts change.

The production build uses MetaMask or OKX Wallet via EIP-6963 or a compatible EIP-1193 provider. The production package excludes the temporary-wallet module. The separate browser test build generates temporary test wallets in memory.

## Build and verification

```sh
npm ci
npm test
npm run build
npm run verify
```

`npm run verify` is read-only. It compares deployment transaction source bytes to the repository, checks execution separately from finalization, and queries the latest finalized state. Python tests exercise cutoff, permissions, duplicate issue, mismatched drafts, changed dates, upstream failure and a simulated equivalence disagreement.

Stable Studionet uses chain ID 61999 and RPC `https://studio.genlayer.com/api`. The manifest is in `public/deployment.json`. Use the GenVM linter with the runner declared in `contracts/docket_loom.py`.

```sh
genvm-lint contracts/docket_loom.py
sha256sum contracts/docket_loom.py
```

To deploy and execute a new test run, use `node scripts/live.mjs evidence/new-run.json` with the authorized Stable Studionet faucet. This script signs real transactions and changes the local deployment manifest after success. The examples require an open Federal Register announcement and may need new document numbers after the current example expires. To reproduce browser acceptance, serve `dist` and `dist-demo` on ports 4173 and 4174 after `npm run build:demo`, set `DOCKET_CHROME` to a Chromium executable, and run `node scripts/browser.mjs evidence/new-browser-run.json`.

A validated public window can be corrected by the source after a dossier is issued. The receipt records the facts at issuance. The workflow uses the Federal Register structured metadata only and does not cross-check other comment systems.
