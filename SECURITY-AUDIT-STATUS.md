# Dependency Security Audit Status

Updated: 2026-12-04
Branch: `security/market-scope-enforcement`
Latest audit with patched overrides: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47386646552
Earlier audit after CLI upgrade: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47386066844

## Latest observed results

The audit workflow generated ephemeral lockfiles in GitHub Actions; no lockfiles were committed to the repository.

### Root / Admin + Emulator tooling

- With Firebase CLI `^15.38.1` and root overrides for `@grpc/grpc-js ^1.13.6`, `tar ^8.0.2`, and `uuid ^11.1.1`: total 15 advisories.
- Critical: 0.
- High: 0.
- Moderate: 15.
- Low: 0.
- Before the CLI upgrade, the root audit reported 30 advisories (1 Critical, 11 High, 18 Moderate). The CLI upgrade plus patched overrides removed all Critical and High findings from the root tooling tree.

Packages reported by the current audit run include:
- No Critical or High packages remain in the latest root audit. Remaining Moderate findings are in the Firebase CLI / development-tool dependency tree, including `@opentelemetry/core`, `archiver`, `archiver-utils`, `exegesis`, `firebase-tools`, `gaxios`, `gcp-metadata`, `glob`, `google-gax`, `googleapis-common`, `minimatch`, `re2`, `rimraf`, and `zip-stream`.
- High: `@firebase/firestore`, `@firebase/firestore-compat`, `@firebase/rules-unit-testing`, `@grpc/grpc-js`, `basic-ftp`, `firebase`, `firebase-tools`, `get-uri`, `pac-proxy-agent`, `proxy-agent`, `zod`.
- Moderate: `@google-cloud/pubsub`, `@opentelemetry/core`, `archiver`, `archiver-utils`, `csv-parse`, `exegesis`, `gaxios`, `gcp-metadata`, `glob`, `google-gax`, `googleapis-common`, `minimatch`, `re2`, `rimraf`, `stream-json`, `universal-analytics`, `uuid`, `zip-stream`.

The audit metadata proposes major-version changes for some top-level tooling packages (including `firebase-tools`, `firebase`, and `@firebase/rules-unit-testing`). Do not apply `npm audit fix --force` blindly. These are development/test dependencies, but the Critical `tar` advisory must still be remediated before a release build or CI environment is treated as secure.

### Cloud Functions runtime dependencies

- After adding the `uuid ^11.1.1` override: **0 advisories**.
- Critical: 0.
- High: 0.
- Moderate: 0.
- Low: 0.
- The Functions audit job passed on workflow `47386646552`.

Direct dependencies reported: `firebase-admin` and `firebase-functions`; transitive packages include `@google-cloud/firestore`, `@google-cloud/storage`, `gaxios`, `google-gax`, `retry-request`, `teeny-request`, and `uuid`.

The audit output's suggested fixes for direct Firebase packages involve major-version changes or version suggestions that do not line up cleanly with the declared dependency ranges. The current Functions audit also flags `uuid <11.1.1` through the Google Cloud dependency chain. Before changing production runtime packages, inspect the full advisory URLs, affected ranges, installed versions, Node 20 support, Firebase Functions compatibility, and emulator/unit tests. Do not downgrade a package simply because npm prints a fix candidate.

## Safe remediation plan

1. Update the audit workflow to print advisory titles, URLs, affected ranges, installed package versions, and suggested fixes so maintainers can make an evidence-based choice.
2. The root Firebase CLI upgrade and three compatible transitive overrides have removed all Critical and High root findings. Remaining Moderate development-tool advisories need a compatibility-tested cleanup; avoid blindly pinning every transitive package.
3. Update root Firebase SDK and Rules Unit Testing packages only in a separate tested change; preserve API compatibility with the existing Rules tests.
4. Review Cloud Functions direct dependency advisories and select supported patched versions for Node.js 20. Run all 61 Functions tests, syntax checks, callable integration tests, and emulator tests after any upgrade.
5. Re-run audit after each small change. Do not merge if any Critical/High issue remains unexplained; record accepted Moderate findings with rationale and expiry.
6. Keep this PR draft until the audit is resolved or formally risk-accepted, and never deploy production functions solely because syntax tests pass.

## Important interpretation

The audit is a security signal, not proof of an exploitable vulnerability in every runtime path. Conversely, passing syntax/unit tests does not remove known dependency advisories. Validation after the dependency overrides: Cloud Functions audit reports zero vulnerabilities. Root tooling audit reports 15 Moderate, zero High, and zero Critical. The Rules Emulator, Functions unit/syntax checks, and Admin Dashboard syntax check are being rerun on the latest dependency head. The repo is improved but not fully audit-clean.
