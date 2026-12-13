# 0085 — UI copy, localization, accessibility and status accuracy

Prepared against the reviewed `vibekord-dev` revision
`0689de00678f36070afcc903ed3654c2659d7b90`, after the local 0080–0084
patch sequence. The roadmap entry deliberately remains prepared, not accepted.
The 0049e rule is to keep product copy concise, preserve real errors, consent
and warnings, and move implementation detail into diagnostics/documentation.

## Findings and changes

- External OBS/WHIP used English strings directly. All 18 new keys are now
  in the client common namespace for en, cs, es, fr, it, ru, zh, pt-BR and tr.
  The URL and masked token fields have associated labels; the two Copy
  buttons have distinct accessible names. The local UI shows the server-issued
  expiration time, hides an expired token and prevents copying it after expiry.
  Busy and expiry status are announced. Token use/consumption and server-side
  expiration remain authoritative; the displayed time depends on the client
  clock. The UI does not claim that an unexpired token is still unused.
  The OBS instructions retain the one-video-track, optional Opus and H.264
  Baseline/no-B-frame guidance and acknowledge AV1 Main already supported
  by the server SDP parser. No codec or capture behavior changes are made.
- Desktop hardware encoder strings previously used English fallback values
  (no matching keys in the locale resources). All 17 keys are supplied in all
  nine locales. Pending, unavailable, busy, failed and complete probe states
  are explicitly distinguished. A missing per-codec probe result is "Not
  tested", never "Unavailable" or "Usable". The result table has column and
  row headers and a caption with the actual test profile (720p60, 4 Mbps).
  The selector has an accessible name. The Windows probe-only limitation
  remains visible; the test does not enable Windows capture.
- Comparing the pinned English common resources with the other eight languages
  found nine missing stream/grid keys in each client locale (72 entries),
  five missing audio-picker keys in each desktop locale (40 entries), and nine
  additional missing Turkish desktop menu/settings keys. Fill these 121 gaps
  and add four Czech/Russian plural variants for hidden-stream counts. The
  audio consent strings retain the distinction between an application process
  and system audio that includes other applications. In the reviewed common
  resources, these were exactly the sets of missing English keys. All 35 new
  keys have nine locale values. Total: 440 newly supplied string values.
- The desktop already resolved locale tags case-insensitively with regional
  fallback. Share that implementation with the client instead of dropping the
  region first (which prevented selecting pt-BR automatically). Keep the
  desktop import path, supported languages, existing saved-language preference,
  fallback to English, and server locale contract. The client language
  selector gains its existing translated accessible label. No new language
  or protocol version is introduced. The Vibekord badge already follows 0049e.

## Evidence and remaining work

Six affected pre-existing TypeScript files were reproduced byte for byte from
GitHub and matched the original Git blob hashes. All 18 modified JSON files
were examined on the pinned revision; the inserted keys were checked against
existing keys and the exact unified-diff context was checked at source line
positions. All 28 locale context checks matched (including Turkish menu).
The patch's roadmap context matches the locally prepared 0084 patch.
The added audit passed against a reconstructed fixture containing the exact
relevant existing reference strings and all new entries. Five locale-selection
regressions passed using a Node test adapter (the checked-in tests use Bun);
five standard-library Python audit tests passed. The isolated locale module
passed strict TypeScript checking, and changed TS/TSX syntax was transpiled
successfully. No full checkout, dependency installation or workspace build was
possible in the preparation environment (GitHub DNS failure, Bun unavailable).

The full 0085 project-wide review remains open. In particular: inherited
non-common namespaces and their plural/interpolation rules, remaining
hardcoded diagnostic/benchmark text (for example AEC formatting), server
error localization, plugin-provided text, tooltip/keyboard/focus behavior,
contrast, screen-reader announcements and actual layout in each language.
Server-supplied error messages may still be English; this patch localizes
client fallback messages, not the server error contract. No claim of full
accessibility or native-speaker review is made.

## Local acceptance

From the repository root, after applying 0080–0085 in sequence:

```fish
python packages/scripts/src/audit-ui-copy-0085.py
python packages/scripts/src/audit-ui-copy-0085-test.py
bun run magic
bun run test
bun run --filter client build
bun run --filter @sharkord/desktop build
```

Run the existing translation inventory (`cd packages/scripts; bun run synci18n`)
for all namespaces. Review the report, including language-specific plurals;
its output alone does not establish copy quality or accessibility. In browser
and desktop, test every supported language, including a fresh pt-BR browser
profile, switching language, existing saved preferences and unknown locales.
Test the OBS/WHIP dialog with keyboard and screen reader, token creation,
copying, expiration while open and while backgrounded, regenerating, cancelling
and active-share state. Verify no expired token is copied and no token appears
in logs. Test all encoder probe statuses, partial reports and disabled Windows
selection, narrow windows and 200% zoom. Verify hidden stream counts and the
explicit audio-picker consent/cancel path. Keep actual warnings and permission
checks; do not mark acceptance based on translation completeness alone.
