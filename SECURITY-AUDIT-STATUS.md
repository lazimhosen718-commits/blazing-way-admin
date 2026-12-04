# Dependency Security Audit Status

Updated: 2026-12-04
Branch: `security/market-scope-enforcement`
Audit workflow: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47385093401

## Latest observed results

The audit workflow generated ephemeral lockfiles in GitHub Actions; no lockfiles were committed to the repository.

### Root / Admin + Emulator tooling

- Total: 30 advisories.
- Critical: 1.
- High: 11.
- Moderate: 18.
- Low: 0.

Packages reported by the current audit run include:
- `tar`: Critical, transitive through `firebase-tools`.
- High: `@firebase/firestore`, `@firebase/firestore-compat`, `@firebase/rules-unit-testing`, `@grpc/grpc-js`, `basic-ftp`, `firebase`, `firebase-tools`, `get-uri`, `pac-proxy-agent`, `proxy-agent`, `zod`.
- Moderate: `@google-cloud/pubsub`, `@opentelemetry/core`, `archiver`, `archiver-utils`, `csv-parse`, `exegesis`, `gaxios`, `gcp-metadata`, `glob`, `google-gax`, `googleapis-common`, `minimatch`, `re2`, `rimraf`, `stream-json`, `universal-analytics`, `uuid`, `zip-stream`.

The audit metadata proposes major-version changes for some top-level tooling packages (including `firebase-tools`, `firebase`, and `@firebase/rules-unit-testing`). Do not apply `npm audit fix --force` blindly. These are development/test dependencies, but the Critical `tar` advisory must still be remediated before a release build or CI environment is treated as secure.

### Cloud Functions runtime dependencies

- Total: 9 advisories.
- Critical: 0.
- High: 0.
- Moderate: 9.
- Low: 0.

Direct dependencies reported: `firebase-admin` and `firebase-functions`; transitive packages include `@google-cloud/firestore`, `@google-cloud/storage`, `gaxios`, `google-gax`, `retry-request`, `teeny-request`, and `uuid`.

The audit output's suggested fixes for direct Firebase packages involve major-version changes or version suggestions that do not line up cleanly with the declared dependency ranges. Before changing production runtime packages, inspect the full advisory URLs, affected ranges, installed versions, Node 20 support, Firebase Functions compatibility, and emulator/unit tests. Do not downgrade a package simply because npm prints a fix candidate.

## Safe remediation plan

1. Update the audit workflow to print advisory titles, URLs, affected ranges, installed package versions, and suggested fixes so maintainers can make an evidence-based choice.
2. Resolve the root tooling Critical `tar` advisory first by upgrading the Firebase CLI/toolchain in an isolated branch and rerunning Rules Emulator, Functions, and Admin validation workflows.
3. Update root Firebase SDK and Rules Unit Testing packages only in a separate tested change; preserve API compatibility with the existing Rules tests.
4. Review Cloud Functions direct dependency advisories and select supported patched versions for Node.js 20. Run all 61 Functions tests, syntax checks, callable integration tests, and emulator tests after any upgrade.
5. Re-run audit after each small change. Do not merge if any Critical/High issue remains unexplained; record accepted Moderate findings with rationale and expiry.
6. Keep this PR draft until the audit is resolved or formally risk-accepted, and never deploy production functions solely because syntax tests pass.

## Important interpretation

The audit is a security signal, not proof of an exploitable vulnerability in every runtime path. Conversely, passing syntax/unit tests does not remove known dependency advisories. The current result is **not security-clean**.
