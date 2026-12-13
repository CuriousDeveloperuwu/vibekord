# 0081: TypeScript, error paths and runtime validation

Status: Prepared, focused implementation. Base `0689de00678f36070afcc903ed3654c2659d7b90`
plus the prepared 0080 modularization patch. No full-project sign-off.

## Findings and scope

The 0076 architecture audit (A76-06) identified a concrete ordering problem:
negotiation rejected obsolete attempts, but the join action still installed
subscriptions, initial data and plugin UI after asynchronous waits. The file
refresh and plugin loading actions also published results without checking
whether their original connection remained current.

- Use the existing Vibekord connection generation (advanced on handshake
  restart and transport close) to invalidate pending client work. The local
  request guard is independent of negotiated capabilities and permissions.
- Check the current generation after the handshake, after the join response,
  after importing subscriptions and after plugin loading. A superseded join
  returns no result; delayed password welcome dialogs and reconnect success
  notifications check the relevant completion. Current errors still propagate.
  A legacy Sharkord handshake still creates a local pending record with a
  null extension offer; no extra network handshake is required.
- Guard plugin component loads by connection and latest bulk request. Commit
  tabs, pages, message components and slots in the same synchronous completion
  instead of returning slots for a later unguarded dispatch. Guard individual
  tab completions against a changed connection or plugin version.
- Bind the file-token refresh lock and publication to the initiating connection.
  An obsolete request cannot overwrite tokens or clear a replacement request's
  lock. Stop retires the lock; disconnected sessions skip refresh work.
- Reject sparse capability arrays (array iteration does not skip holes as
  `Array.every` does). Preserve optional negotiation, known-capability
  filtering, deduplication, version, limits and existing encoding policy.
- Narrow the accepted Quick Stream resolution and codec through typed literal
  whitelists rather than casting unknown strings. Retain all numeric bounds,
  accepted values and the quality-only output shape.

No new runtime dependency, public wire format, database migration, permission
rule, bridge version, user setting, codec preference or feature removal.
This change is limited to the identified paths. It does not cancel already
sent tRPC requests, undo side effects of imported plugin module code, guard
all subscription events or solve server-side duplicate join requests. Review
transport-close ownership, the remaining async event paths and media lifecycle
races in the continued 0081/0084 audit. Test plugin removal/reload concurrency
and all upstream client/server pairings before release.

## Preparation evidence

- Exact original line ranges for all 27 code/roadmap hunks were compared with
  the pinned GitHub source (the 0080 roadmap row is the known postimage).
  The full original shared protocol and Quick Stream model files also matched
  their remote lengths and FNV-1a checksums.
- `git apply --check`, application and `git apply --reverse --check` passed
  in a fixture with those exact original regions and the two full parser files.
  The other untouched regions were placeholders, not a full checkout.
- Eight new tests passed using Node 22's test runner with transpiled TypeScript
  and the `bun:test` import adapted to `node:test` in the temporary copies.
  Strict TypeScript checks passed for the request-generation module, shared
  protocol and Quick Stream model using the pinned shared profile type and
  minimal Node type declarations. These are isolated checks, not a project
  type check or a mounted client connection test.
- A local repository clone was blocked by DNS resolution and Bun is not
  available in the preparation environment. Workspace formatting, lint, type
  checks, Bun suite, actual join/reconnect integration and runtime tests remain
  open. No measured performance or release-readiness claim.

## Integration gates

Apply after 0080 in a clean checkout. Preserve user changes. Run the existing
workspace gates and record the actual commit and results:

```fish
bun run magic
bun run test
bun run --filter client build
```

Run the 0074/0075 interoperability and stability checks. In a disposable
session exercise disconnect during handshake, delayed join completion,
password retry, server switch, reconnect during plugin imports, two plugin
component updates completing out of order, and a pending file-token refresh
across reconnect. Verify the newest state remains authoritative and that normal
password and no-password Sharkord joins still work. Check Quick Stream profile
load and start on the supported desktop targets. The full audit is not closed.
