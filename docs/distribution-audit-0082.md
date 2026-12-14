# 0082 - Dependency, asset, license and distribution-size audit

Status: Prepared (source and lockfile review plus executable local audit).
Reference: `0689de00678f36070afcc903ed3654c2659d7b90` on `vibekord-dev`,
with 0080/0081 prepared separately. No dependency, model, runtime asset,
protocol, permission, license grant or persisted setting is changed here.
Full installed-dependency, packaged-artifact and redistribution review is open.

## Findings from the pinned repository

The complete GitHub tree and root Bun text lockfile were inspected on
2026-12-13. The lock contains 1,262 resolution keys, including eight workspace
links; 1,126 distinct registry name/version identities remain after deduplicating
nested resolutions. These numbers include development, optional, platform-specific
and transitive packages, and are not counts of distributed components. The
separate workspace lockfiles are not substituted for the root lockfile.

| Relevant resolved dependency | Version | Why it needs review |
| --- | --- | --- |
| `@workadventure/noise-suppression` | 0.2.0 | DeepFilterNet worklet and Vite asset plugin |
| `@ricky0123/vad-web` | 0.0.30 | Inspect transitive audio/model assets; presence in lock does not prove shipment |
| `fft.js` | 4.0.4 | DSP dependency candidate |
| `@vencord/venmic` | 7.2.5 | Optional native desktop audio dependency |
| `electron` | 44.10.2 | Desktop runtime and bundled third-party notices |
| `mediasoup` | 3.32.2 | Server SFU and independently downloaded platform worker |

Do not infer that a package is safe to remove from the fact that its runtime
code is lazy-loaded, its name is absent from application imports, or it is not
installed on the current operating system. Preserve the existing lock and
cross-platform compatibility. Inspect actual lock dependencies, build inputs,
patches, generated files and native runtime before any removal or upgrade.

### Tracked asset baseline

The pinned tree has 2,539,092 bytes in `apps/client/public/` (nine files).
There are no separately tracked `.wasm`, `.onnx` or `.tflite` blobs in the tree.
That is **not** evidence that the built client has no WASM or models.

| Tracked file | Bytes | Git blob SHA-1 |
| --- | ---: | --- |
| `apps/client/public/rnnoise/rnnoise-bundle.js` | 1,936,095 | `8e54639586f046a4c862e5399fa4da0c80eecbbf` |
| `apps/client/public/rnnoise/rnnoise-worklet-processor.js` | 2,994 | `18b819df3cba725c3e1f9ef77032aa17e1c9964e` |
| `apps/client/public/logo.webp` | 347,502 | `b985c0ab3045a1bf641fa02c48f6706ef15e91bb` |
| `LICENSE` | 1,070 | `745b9180d8f4249c52d14859b8723642d14508fa` |

RNNoise is loaded from `/rnnoise/rnnoise-bundle.js` by `rnnoise-worklet.ts`;
its processor describes Emscripten glue with inline WASM. The bundle entered
repository history in `d8149e9cb205aaccb0593441e71f40b9c1430e0f` and remains
active as a selectable engine and a fallback. The exact upstream revision,
Emscripten build inputs, model provenance and complete notices are unresolved.
Do not delete the processor source or rewrite the bundle merely to reduce size.

DeepFilterNet loads `@workadventure/noise-suppression/deepfilternet` dynamically;
`apps/client/vite.config.ts` uses its asset plugin. Inspect the installed package
and emitted output, including generated worklet chunks, embedded bytes, model
weights and any retired DTLN candidates. Package files are not proof of inclusion
in the final bundle. Patch 0078 already removed 3,944,623 tracked bytes of obsolete
DTLN source/assets; no additional size reduction is claimed for 0082.

### Redistribution evidence and open blockers

These are review findings, not a legal clearance or a complete notice bundle.
The root MIT license applies to the project's own licensed code; it cannot
relicense third-party binaries, models or dependencies.

| Component | Available evidence | Required before distribution |
| --- | --- | --- |
| Sharkord/Vibekord | Root `LICENSE` and attribution in README | Retain original copyright and license in source and distributed material |
| RNNoise | The npm tarball for `@jitsi/rnnoise-wasm@0.2.1` identifies Jitsi commit `cb529a59a8478fe604e57986fc96afdaecfa6fb7`, which pins Xiph RNNoise `372f7b4b76cde4ca1ec4605353dd17898a99de38`. The two JavaScript adaptations and appended worklet reproduce the shipped bundle byte for byte. | Jitsi's packaged license and Xiph's exact `COPYING` are shipped in `apps/client/public/rnnoise` with source links. Review any separately sourced model or Emscripten notices and check the final release artifact. |
| DeepFilterNet | The npm 0.2.0 package model archive is byte-identical to the DeepFilterNet v0.5.6 model. The packaged WASM is byte-identical to the WorkAdventure fork at `7e00a1b7522f044a31776fddc249a97a98de94ed`, whose build script pins DeepFilterNet commit `d375b2d8309e0935d165700c91da9de862a99c31` and patches tract. [Maintainer clarification](https://github.com/Rikorose/DeepFilterNet/commit/7b14b895fe7fc42cab72b4a4c1e49c982bd6404b) covers the model weights. | Include the MIT text and patched build links in the artifacts. The Rust/WASM transitive notices still need review. |
| WorkAdventure wrapper | The 0.2.0 package includes an MIT license. Registry metadata points to `7e00a1b7522f044a31776fddc249a97a98de94ed`. | Its packaged notice is copied into the web client's public assets alongside the DeepFilterNet notice. Validate copies in final build artifacts. |
| Retired DTLN | Historical blobs remain in Git | Review historical distribution obligations and retain applicable historical attribution; check built output for retired runtime assets. |
| OBS/libobs | [OBS COPYING](https://github.com/obsproject/obs-studio/blob/master/COPYING); native CMake explicitly links `OBS::libobs` | Confirm exact linked OBS revision and license obligations for the helper, modules, dependencies, corresponding source and redistribution materials. The existing external OBS/WHIP path is distinct. |
| Electron, mediasoup worker, native audio and platform libraries | Workspace manifests, root lock, platform staging and package workflows | Collect notices and exact version/source evidence from real artifacts, including worker binaries, Electron/Chromium, optional venmic and all staged shared libraries. A manifest's license string is not a complete license text. |

Linux packaging includes `native/capture/runtime/**` when staged. Windows has
an opt-in native runtime audit package configuration. The staging scripts copy
selected libraries, helper executable and module data, but do not constitute a
complete license inventory. Do not publish staged runtimes before review.
Record the exact SDK/runtime build, library and module hashes, source acquisition,
license texts, applicable source/build instructions and the artifact distribution
scope. Do not silently drop native capture or bypass runtime compatibility gates.

The server build downloads a matching mediasoup worker per target, embeds the
worker and interface archive, and creates Brotli and gzip sidecars. The complete
binary size cannot be inferred from Git blobs or client JavaScript alone. Electron
AppImage/NSIS/MSI/DMG archives also require separate packaged-content review.

## Reproducible local evidence

Run in a disposable, clean checkout after applying/committing 0080-0082. Use
Python 3.9+ and Git; the audit adds no dependency, executes no package scripts,
installs nothing, and makes no network requests. Use an evidence directory outside
the checkout. Reports may contain private dependency names; review before sharing.

```fish
set evidence (mktemp -d)
python packages/scripts/src/audit-distribution-test.py
python packages/scripts/src/audit-distribution.py > $evidence/source.json
bun install --frozen-lockfile
bun run --filter client build
python packages/scripts/src/audit-distribution.py --require-client-build > $evidence/client.json
```

Then use the 0076 build gates and platform-specific 0072/0073 package procedures
in the same disposable checkout. After fresh server and desktop builds/packages,
run the audit again and retain the JSON and commands with the revision. Do not
publish packages or run production services to obtain the report.

```fish
python packages/scripts/src/audit-distribution.py --require-client-build > $evidence/distribution.json
```

The audit records:

- HEAD, dirty flag, root lock SHA-256, direct dependency names by declaration
  type, lock entries and exact name/version installed candidates, integrity
  strings, license metadata, notice-file names/hashes, and unresolved entries.
  It inspects standard workspace/root `node_modules` and Bun's local `.bun`
  store. Missing platform packages, non-registry entries, unresolved links or
  different versions are review items, not automatically broken dependencies.
  Matching name/version is not proof of integrity or which resolution shipped.
- Git-tracked asset candidates with committed blob hashes and sizes. Tracked
  data and working-tree/output evidence are kept separate.
- Separate SHA-256 inventories and logical sizes for client `dist`, desktop
  `out`, desktop `dist`, staged OBS runtime and server `build/out`. It also
  inventories locally installed selected DSP packages (excluding nested
  dependencies), checks WASM magic bytes and searches JS for inline-WASM markers.
  These markers and extensions are heuristics, not an exhaustive model detector.
- Separate counts of precompressed sidecars and other bytes. Archives, unpacked
  directories and staging areas can overlap; never add all their totals as an
  installed footprint. Archive contents are not extracted by this tool. Inspect
  unpacked final packages and internal server assets using the existing package
  and build verifiers. It does not traverse external symlink targets; skipped
  paths and absent outputs are explicit. Hardlinks count as logical file bytes.

`--require-client-build` fails if the client output is absent/linked, required
public RNNoise content does not match the local source, index is missing/empty,
known retired public DTLN assets appear, a `.wasm` magic header is invalid, or
precompressed client sidecars lack their original. Exit 2 indicates a read,
parse or Git failure. A successful run only means the requested structural
checks passed; license review is always recorded as not performed by the tool.
It does not establish output freshness or verify browser decoding of WASM.

Compare reports only for identical build commands, compression mode, target,
architecture and dependency install. Compare client original payload, sidecars,
server executables and desktop artifacts independently. Inspect largest files
and candidates with their hashes; justify any pruning with dynamic/runtime
reachability and regression evidence. Keep unapproved or ambiguous assets on
the review list rather than silently deleting them. Use 0083 for measured
performance changes and 0086 for release/CI enforcement after review.

## Verification and limits

The remote tree and complete lockfile were read; upstream license references
were checked separately. Twelve Python unit/integration tests passed in this
preparation environment, including Bun JSONC parsing, version-specific license
evidence, isolated package layouts, external symlink rejection, file/sidecar
sizes, inline WASM markers, missing outputs, client asset checks and CLI exit
behavior. The patch was checked against reconstructed pinned/0081 contexts.
Full clone access was blocked by DNS and Bun is unavailable here. No actual
installed-dependency scan, client/server/Electron build, native packaging,
archive content audit or final license clearance was performed for this revision.
