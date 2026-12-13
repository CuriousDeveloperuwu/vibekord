# 0078 — Retire obsolete DTLN implementation

Integrated from the locally generated deletion patch. The reviewed snapshot was
based on `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79` with 0072–0077 and the
existing audit changes applied. The legacy migration tests passed and the fresh
client build contains none of the retired assets.

## Removal evidence

The active voice-provider and processed microphone-test paths both call
`createNsChain` in `ns-worklet.ts`. That calls `createDeepFilterNetChain`, which
owns the stable 48 kHz graph. The old standalone 16 kHz `createDtlnChain` is a
separate implementation, not the current fallback. The generated patch removes
only these exact reviewed blobs, after a clean-checkout reference scan and
explicit local review. Git retains their history.

| Removed path | Original bytes | Git blob SHA-1 |
| --- | ---: | --- |
| `apps/client/src/helpers/audio-worklet/dtln-worklet.ts` | 1,879 | `3ab5268a5f8ffd8dd0505aec35d04c8794a17b6b` |
| `apps/client/public/dtln/dtln-processor.js` | 3,938,061 | `bbd0cda94a4ab47ae89f36be96b01c139991212a` |
| `apps/client/public/dtln/resampling-postscript.js` | 4,683 | `ad2ca7e0bc1b4c950a0049cdf6d86f7b822ca511` |

Total tracked source/asset reduction: 3,944,623 bytes (not a measured installed
or compressed build-size reduction). DeepFilterNet3, RNNoise, browser suppression,
AEC, the stable microphone graph, all permission checks, media APIs, dependencies,
and all unrelated features stay unchanged. No DB migration, settings reset,
cache-wide deletion or user data removal. Historical attribution remains intact;
check the removed third-party assets' notice/source obligations before shipping
(0082). The generator cannot decide licensing or reachability through dynamically
constructed paths by itself.

## Retained compatibility

- Keep `NoiseSuppression.DTLN` as a legacy persisted value and browser
  device-settings normalization to DeepFilterNet3; never expose DTLN as an active
  engine or select it as a new default.
- Keep `pickGlobalDeviceSettings` and version-1 shared/global backup parsing of
  `dtln` → `deepfilternet`. Preserve effects, devices, profiles and bridge versions.
- Keep existing validation of current settings, including rejection of DTLN in
  current version-2 backups. Preserve explicit off, standard, RNNoise and DFN.
- Old browser caches may still contain the retired asset. Do not clear every
  Cache Storage entry: older clients/server versions may still legitimately use
  their own version of it. Prove the current built client does not load it.
- Do not change Sharkord's media contract or require the Vibekord handshake.

Nonhistorical DTLN-reference paths reported to the local reviewer before
removal (review exact lines in the generator output, not merely this path list):

- `apps/client/src/components/devices-provider/index.tsx`
- `apps/client/src/components/server-screens/user-settings/devices/index.tsx`
- `apps/client/src/i18n/locales/cs/settings.json`
- `apps/client/src/i18n/locales/en/settings.json`
- `apps/client/src/i18n/locales/es/settings.json`
- `apps/client/src/i18n/locales/fr/settings.json`
- `apps/client/src/i18n/locales/it/settings.json`
- `apps/client/src/i18n/locales/pt-BR/settings.json`
- `apps/client/src/i18n/locales/ru/settings.json`
- `apps/client/src/i18n/locales/tr/settings.json`
- `apps/client/src/i18n/locales/zh/settings.json`
- `apps/client/src/types.ts`
- `packages/shared/src/__tests__/global-media-preferences.test.ts`
- `packages/shared/src/global-media-preferences.ts`

## Required local gates

Before generating, review the entire report from the external 0078 generator.
Check imports, dynamic URLs, plugins, test/build/package references, old browser
and desktop data, and third-party notices. Run `bun run test` on the pre-removal
revision and record its result. Do not mark unrelated `knip` findings dead based
on its output alone. Keep any disputed candidate until its call paths are proven.

After applying, run:

```fish
bun run format:check
bun run check-types
bun run lint
bun run test
bun run --filter client build
```

Run the full baseline gates from 0076 in a disposable checkout, repeat 0077's
structural inventory, and inspect freshly built client assets and network requests
for the retired loader/processor. Do not inspect a stale dist directory as proof.
Run the added legacy migration test in the shared workspace. Test a browser
profile with an old DTLN preference and a version-1 desktop backup with DTLN,
without touching real user data. Check actual active suppression and fallback
behavior, settings persistence, processed A/B test and live call mute/PTT;
verify no unfiltered microphone is sent if requested suppression fails. Repeat
mixed Sharkord/Vibekord voice tests. Record exact revision, commands and results;
no full build or live audio acceptance is claimed by this patch.

## Other cleanup candidates

Unreachable exports, duplicate helpers and inherited assets outside these three
files remain for local full-repository review. No speculative removals or
lifecycle refactors belong in 0078. Consolidation follows in 0079; preserve public
SDK methods, dynamic plugin and Electron entry points, migrations and old data.
