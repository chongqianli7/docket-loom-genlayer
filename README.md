# Docket Loom

Docket Loom turns public consultation preparation into a verifiable internal handoff. An organizer seals an exact draft with SHA-256 and assigns a separate reviewer. The reviewer verifies the official comment dates through GenLayer and approves the matching draft. The organizer can only issue the handoff once the contract independently rechecks the dates. An issued dossier can be downloaded as JSON and checked by ID.

[Open the consultation desk](https://chongqianli7.github.io/docket-loom-genlayer/) · [Stable Studionet contract](https://explorer-studio.genlayer.com/address/0x416B5e5eA9fc94Df4852DFCd5dF3cE4A5eF08b25) · [Script-signed evidence](evidence/script.json) · [Official lint output](evidence/lint.txt)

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

`inspect` and `issue` independently fetch the [official Federal Register Documents API](https://www.federalregister.gov/developers/documentation/api/v1), using a fixed origin and the dossier document number to request the publication and comment closing dates through GenVM's nondeterministic web interface. The strict equivalence principle requires validators to reproduce the exact normalized document dates or the same explicit absent-record result. A missing window or a changed window prevents issuance. Upstream server failures abort the operation without advancing the dossier. Permissions, digest equality and cutoff are contract rules. HELD and ISSUED are terminal. A new dossier can be created when facts or drafts change.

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

## Acceptance evidence

- Dossier 1 was issued after checking Federal Register document 2026-24372. [Issuance transaction](https://explorer-studio.genlayer.com/tx/0x134d2bee334b539a666202b3839f0766f29437bfc238cd0e10139ab1eff1cf9a)
- Dossier 2 was held because Federal Register document 2024-18824 has no closing date. The successful validation transaction wrote a blocked business outcome. [Hold transaction](https://explorer-studio.genlayer.com/tx/0xa6394591cc21b65e30bd7ac0423000fed5b29434246de2cd26a4d0e7325c320c)
- Dossier 3 was issued after four browser-signed transactions using separate test identities. [Browser receipts](evidence/browser.json) · [Independent read-only verification](evidence/verify.txt)
- The published site was checked in Chromium at 1440 × 1000 and 390 × 844, including the interactive folio, wallet entrance, downloadable issued handoff and held record. The headless setup relayed real HTTPS responses. [Visitor evidence](evidence/public-visitor.json) · [Desktop](evidence/folio-1440.png) · [Narrow viewport](evidence/folio-390.png) · [Desktop held record](evidence/viewport-1440.png) · [Narrow held record](evidence/viewport-390.png)

The browser signature test used the separate Demo build. Physical phones and live wallet extensions were outside that browser run. Upstream outage and validator disagreement were covered by local unit tests.
