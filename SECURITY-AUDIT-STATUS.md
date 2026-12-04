# Dependency Security Audit Status

Updated: 2026-12-04
Branch: `security/market-scope-enforcement`
Audit workflow after Firebase CLI upgrade: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47386066844
Previous audit before CLI upgrade: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47385093401

## Latest observed results

The audit workflow generated ephemeral lockfiles in GitHub Actions; no lockfiles were committed to the repository.

### Root / Admin + Emulator tooling

- After upgrading root `firebase-tools` from `^14.0.0` to `^15.38.1`: total 22 advisories.
- Critical: 0.
- High: 6.
- Moderate: 16.
- Low: 0.
- Before the CLI upgrade, the root audit reported 30 advisories (1 Critical, 11 High, 18 Moderate). The Critical `tar` finding is no longer Critical after the upgrade, but `tar` remains High and other High findings remain.

Packages reported by the current audit run include:
- `tar`: High, transitive through `firebase-tools` (the previous Critical classification was removed by the CLI upgrade, but the installed tree still contains a vulnerable tar range).
- High: `@firebase/firestore`, `@firebase/firestore-compat`, `@firebase/rules-unit-testing`, `@grpc/grpc-js`, `basic-ftp`, `firebase`, `firebase-tools`, `get-uri`, `pac-proxy-agent`, `proxy-agent`, `zod`.
- Moderate: `@google-cloud/pubsub`, `@opentelemetry/core`, `archiver`, `archiver-utils`, `csv-parse`, `exegesis`, `gaxios`, `gcp-metadata`, `glob`, `google-gax`, `googleapis-common`, `minimatch`, `re2`, `rimraf`, `stream-json`, `universal-analytics`, `uuid`, `zip-stream`.

The audit metadata proposes major-version changes for some top-level tooling packages (including `firebase-tools`, `firebase`, and `@firebase/rules-unit-testing`). Do not apply `npm audit fix --force` blindly. These are development/test dependencies, but the Critical `tar` advisory must still be remediated before a release build or CI environment is treated as secure.

### Cloud Functions runtime dependencies

- After the root CLI upgrade: total 8 advisories.
- Critical: 0.
- High: 0.
- Moderate: 8.
- Low: 0.

Direct dependencies reported: `firebase-admin` and `firebase-functions`; transitive packages include `@google-cloud/firestore`, `@google-cloud/storage`, `gaxios`, `google-gax`, `retry-request`, `teeny-request`, and `uuid`.

The audit output's suggested fixes for direct Firebase packages involve major-version changes or version suggestions that do not line up cleanly with the declared dependency ranges. The current Functions audit also flags `uuid <11.1.1` through the Google Cloud dependency chain. Before changing production runtime packages, inspect the full advisory URLs, affected ranges, installed versions, Node 20 support, Firebase Functions compatibility, and emulator/unit tests. Do not downgrade a package simply because npm prints a fix candidate.

## Safe remediation plan

1. Update the audit workflow to print advisory titles, URLs, affected ranges, installed package versions, and suggested fixes so maintainers can make an evidence-based choice.
2. The root Firebase CLI upgrade to `^15.38.1` has already removed the Critical classification and reduced the root count from 30 to 22. Continue by identifying patched compatible transitive versions (especially `tar >=8.0.2`, `@grpc/grpc-js >=1.13.6`, and `uuid >=11.1.1`) and testing them through an isolated dependency update.
3. Update root Firebase SDK and Rules Unit Testing packages only in a separate tested change; preserve API compatibility with the existing Rules tests.
4. Review Cloud Functions direct dependency advisories and select supported patched versions for Node.js 20. Run all 61 Functions tests, syntax checks, callable integration tests, and emulator tests after any upgrade.
5. Re-run audit after each small change. Do not merge if any Critical/High issue remains unexplained; record accepted Moderate findings with rationale and expiry.
6. Keep this PR draft until the audit is resolved or formally risk-accepted, and never deploy production functions solely because syntax tests pass.

## Important interpretation

The audit is a security signal, not proof of an exploitable vulnerability in every runtime path. Conversely, passing syntax/unit tests does not remove known dependency advisories. Validation after the CLI upgrade: Firestore Rules Emulator, Cloud Functions syntax/unit validation, and Admin Dashboard syntax validation passed on commit `e9049b08`; audit still fails with 22 root and 8 Functions advisories. The current result is **not security-clean**.
