# 0086 — CI, platform packaging and release identity

Prepared against `0689de00678f36070afcc903ed3654c2659d7b90` plus prepared
patches 0080–0085. This is a focused CI and packaging hardening patch, not a
completed release. Do not equate an uploaded Actions artifact with a release.

## Findings and changes

- CI previously omitted direct pushes to `vibekord-dev`. Include that branch
  while retaining main/development, pull requests, dispatch and reusable CI.
  Keep format/lint/type gates and workspace Bun tests; add the desktop build,
  verify compiled server outputs, and run standalone Python and Node audit
  suites (including 0082, 0083, 0085 and the new candidate checks). Keep strict
  failure propagation; none of these jobs are allowed to fail silently.
- E2E and the server build action now use the frozen Bun lockfile. E2E installs
  the Chromium browser and its system dependencies, sets the local WebRTC
  announced address/port used by the earlier headless tests, and retains the
  Playwright report for seven days, including on failure. Reports contain test
  data; use disposable seeded environments, never production credentials.
- The inherited Desktop Release workflow would upload to
  `Sharkord/sharkord-desktop`, even though electron-builder is configured for
  `CuriousDeveloperuwu/vibekord`. It could subsequently rebase and tag a
  different source from that actually packaged. The inherited server release
  also advertised a macOS x64 artifact which the server build no longer creates
  and published a `sharkord:latest` image before acceptance.
- Both manual release workflows now produce **candidate-only Actions artifacts**,
  without GitHub Releases, cross-repository tokens, version commits, tags, or
  stable Docker publication. They have read-only repository permissions. The
  existing bump choices still work for the temporary build version; the manifest
  records the checkout SHA and the actual resulting package version. A bumped
  candidate is not a tagged, clean version-bump commit. 0089 must establish that
  relationship before distribution. This intentionally pauses release publication
  until the outstanding license, security, regression and update checks are met.
- The separate, manually dispatched development-image workflow remains a publish
  operation, limited to `CuriousDeveloperuwu/vibekord` on `vibekord-dev`. It checks
  the server artifacts, uses `<DOCKER_USERNAME>/vibekord:dev` and fork OCI labels.
  Its credentials and registry namespace must be controlled by the fork owner;
  review redistribution obligations even for development images. No stable image
  is pushed by either candidate workflow.
- The standalone server updater previously targeted the upstream repository and
  could replace a fork executable. Point its configuration at the fork but gate
  **all** update queries and installs until a verified fork update feed exists.
  While gated, report the running version, `canUpdate: false` and `hasUpdate: false`;
  no periodic timer, network check, or automatic installation is started. Preserve
  the existing management RPC response shape. The desktop updater is already
  disabled and stays disabled. Preserve the user's saved update preference for a
  future verified feed; no migration or silent enabling of updates.

## Candidate verification

`packages/scripts/src/verify-release-candidate.py` uses only Python 3.11+ standard
library. It checks the complete four-target server output inventory and validates
`release.json` against the requested package version, target labels, sizes and
SHA-256 digests. The generated `candidate-manifest.json` inventories the release
metadata as well as binary files. Reject missing, extra, linked, empty, duplicate
or mismatched server artifacts. Keep the historical `sharkord-*` internal binary
names, Docker executable/data paths, `SHARKORD_*` environment variables, package
names, database schema, URLs, protocol and SDK compatibility. The candidate
artifact collection, fork repository, desktop identity and development image are
Vibekord-branded; a migration of internal executable names is not required here.

Desktop candidate jobs build Linux x64 AppImage, Windows x64 NSIS/MSI, and macOS
x64/arm64 DMG/ZIP as configured by electron-builder. Each runs desktop typecheck
and Bun tests. Require no staged native runtime in these builds. Linux uses the
existing verifier on unpacked and extracted AppImage layouts, including matching
venmic architecture; Windows uses the existing unpacked and installer checks.
The candidate verifier additionally requires the complete platform-specific
Vibekord filename set, rejects unexpected distributable files and fingerprints
any allowed same-platform metadata/blockmaps. Upload separate platform artifacts
with distinct names, avoiding accidental merging of update metadata. macOS
artifact checks in this patch are filename/nonempty/hash checks, not Mach-O,
notarization, installation or runtime checks. Metadata is inventoried, not
validated as a safe updater feed. Unsigned packages remain diagnostic candidates.
Native OBS packaging remains in the existing local audit workflows; no staged
OBS libraries are added to release candidates, pending 0082 licensing review.

The manifest is an integrity inventory, not an authenticated signature or proof
of provenance. Run on a clean, trusted checkout, do not point the verifier at
live build outputs while the build is writing them, and preserve the source SHA,
workflow run/attempt, logs, manifests and package checksums together. GitHub CI
artifacts are retained for 14 days; retain reviewed release evidence separately.

## Local gates (fish)

```fish
bun install --frozen-lockfile
bun run format:check
bun run lint
bun run check-types
bun run test
python packages/scripts/src/verify-release-candidate-test.py
node --test packages/scripts/src/release-updater.test.mjs
python packages/scripts/src/audit-ui-copy-0085.py
bun run --filter '@sharkord/desktop' build
cd apps/server
bun run build
cd ../..
python packages/scripts/src/verify-release-candidate.py server --dist apps/server/build/out --version-file package.json --revision (git rev-parse HEAD)
```

Run the native package verifier suites from 0072–0073, the existing independent
package-audit workflows, CI and E2E on the exact integrated branch. Run both
manual candidate workflows, compare inventories with actual artifacts, install
on Linux/Windows/macOS, and execute the real hardware/permission/voice matrix.
Confirm the fork updater remains unsupported in the client and no upstream
release traffic or installation occurs. Do not re-enable updates based on a
filename or a passing synthetic test. 0089 needs distinct, tested server and
desktop release channels (including tag conventions, checksums/signing,
metadata routing and rollback), exact versioned source, full acceptance and
reviewed license/notice coverage before publishing. Retain the upstream MIT
attribution and all compatibility contracts.

## Evidence and limits

The complete original seven changed code/workflow files were compared to their
Git blob hashes. Roadmap context includes prepared 0083–0085 rows. Twelve new
Python tests exercise actual candidate validation with synthetic artifacts, and
two isolated Node tests exercise the actual TypeScript updater with stubbed
external boundaries in standalone production and Docker. These do not replace
Bun, hosted workflow validation or real package tests. Full clone remains
unavailable in this environment (GitHub DNS failure); Bun is absent. The hosted
CI run, package names generated by real builders (especially macOS), runtime
installation, full test suite, release signing and updater integration remain
unverified. Do not mark the project ready to distribute based on this patch.
