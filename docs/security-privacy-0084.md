# 0084 — Focused security and privacy hardening

Status: prepared, not accepted as a completed security audit. Source review is
based on `0689de00678f36070afcc903ed3654c2659d7b90` (`vibekord-dev`, 0072–0079
integrated). Apply after the local 0080–0083 patches. These changes do not
introduce a dependency, database migration, new IPC channel, token format,
capability, permission grant, or change to the authentication defaults.

## Findings and changes

| Area | Finding / change | Remaining evidence |
| --- | --- | --- |
| Signed attachment URLs | The old signature check compared JavaScript string lengths before calling `timingSafeEqual` on UTF-8 bytes. Malformed tokens could produce an exception instead of rejection. Validate the existing lowercase hex format and safe positive expiry, then reuse the existing byte-safe comparison helper. Reject noncanonical decimal expiry query parameters rather than accepting a prefix. | Real HTTP 403 responses and refresh-route regression. |
| Central Electron IPC | `handleIpc` validated the sender's WebContents but not its current main frame. Reject absent, detached/replaced and subordinate frames before dispatch. Shell-only calls must also originate from the configured shell URL's protocol and host, not merely from the shell WebContents. | Packaged shell, dev shell, server view and iframe tests on Electron. |
| Capture ownership | The display-media handler checked the originating frame for Quick Stream and certain audio paths, but ordinary video-only selection did not have the same check. Require the active server's current main frame and matching server origin at entry and when accepting the selection; retain existing generation checks and separate audio authorization. | Chromium, Quick Stream, portal, native, Windows and macOS device acceptance. |
| Local desktop data | The server store wrote via a predictable sibling temporary path. Use a unique private temporary directory on the same filesystem and an exclusively created file, then rename into place. Newly created directories use mode 0700 and files use mode 0600 on POSIX. Preserve the existing JSON, including unreadable legacy global-media settings. | Windows ACL/rename behavior and existing profile migration. |
| Debug logging | Remove the full join response from the browser debug log; it contains private server state and may include signed file URLs. Retain the successful join diagnostic without the response payload. | Inspect live debug logs and diagnostic exports across all flows. |

The stricter input checks intentionally reject malformed/noncanonical tokens and
URLs. Existing generated tokens, unexpired URLs, and the separate bounded file
refresh grace path retain their behavior. The ordinary screen picker now rejects
new requests from an inactive server, subframe or foreign origin; already-active
streams are not stopped by this change. Do not treat successful local capture
permission or a negotiated Vibekord capability as server authentication.

Private file permissions are applied on subsequent successful store writes.
Existing parent directories are not recursively chmod'ed, old temporary files
are not deleted, and POSIX mode bits do not establish Windows ACLs. This is not
at-rest encryption or a defense against another process running as the same
user. A hard crash can leave a private staging directory behind. Do not remove
unrecognized files or existing browser storage as part of this patch.

## Reviewed trust boundaries and open items

- Authentication: `http/login.ts` has login rate limiting, failed-attempt
  lockout, generic invalid-credential responses, a dummy password verification
  path for unknown users, Argon2 verification and legacy hash migration.
  `utils/trpc.ts` has authenticated-procedure middleware. `refresh-tokens.ts`
  verifies a signature within the refresh grace period and rechecks access to
  message channels. Preserve existing behavior; test token revocation, expired
  credentials, banned/kicked users, role changes, OIDC handoff and session reuse.
  No comprehensive route-by-route permission proof is claimed.
- Electron: reviewed `handle-ipc.ts`, `register-ipc.ts`, shell permission
  handlers, `server-views.ts`, and `preload/server-view.ts`. Keep sandboxing,
  context isolation, remote node-integration prohibition and isolated sessions.
  Existing server-view capture IPC checks ownership and origin in multiple
  paths. The three global bridge calls using `anySender` remain available to
  top-level pages (read rail visibility, toggle rail, open settings); they do
  not confer shell-only server management privileges. Audit every per-view
  handler, navigation/redirect lifecycle, popup/external URL handling and
  permission callback independently. A trusted origin is not an XSS defense.
- Capture: `routers/voice/native-share.ts` checks voice permissions and negotiated
  support; WHIP HTTP handlers enforce secure transport or the local exception.
  `native-capture.ts` checks token shape and capture owner and passes the relay
  token through stdin rather than exposing the server bearer to the child.
  Keep user confirmation, source/audio scope and ticket lifecycle intact. Test
  cancellation, navigation, reconnect, role loss and server removal while a
  chooser or helper startup is pending.
- Network/media proxy: `resolvePublicAddress` rejects nonpublic resolved IPs,
  and `fetchPublicMedia` rechecks redirect destinations. However the validated
  DNS answer is not bound to the subsequent connection in `fetchPublicMedia`.
  DNS-rebinding/TOCTOU resistance remains an unresolved release gate. Use a
  transport with verified destination binding and correct TLS hostname/Host
  semantics; test all redirect hops and IPv4/IPv6. Do not claim SSRF protection
  from the DNS precheck alone. Review request time/size limits, forwarded-origin
  trust and outbound requests in other helpers as part of the same gate.
- Storage/privacy: signed URLs use private bounded caching in `public.ts`;
  plugin bundle delivery is restricted to enabled plugin client entry files.
  Browser auto-login tokens remain in local storage and session tokens in
  session storage; changing their storage/authentication design would require
  compatibility and migration work. Review plugin code trust, CSP, cache and
  export retention, HTTP/file access logs, diagnostic redaction, OS credential
  storage and backup scope. Do not log or export live credentials or raw SDP.
  Public IP discovery may contact external services when the server is not
  explicitly configured with an announced address; document this behavior and
  review opt-out/configuration in the final privacy acceptance.

## Verification

The new regression suites cover main-frame identity and shell URL matching,
canonical timestamps, malformed signature encodings, expired-signature refresh
semantics, atomic writes, POSIX permissions, old temporary-file preservation,
symlink handling and failed-write cleanup. Ten isolated tests passed using
Node 22.16.0 and a Bun test adapter (the database token lookup was stubbed; actual
HMAC and filesystem operations ran). The four standalone production helpers
passed TypeScript strict checking. The full Bun/Electron workspace is not
available in the patch-generation environment; do not count these tests as
end-to-end authorization, packaging or capture acceptance.

Run from the root of a disposable clean checkout after applying 0080–0084:

```fish
bun run magic
bun run test
bun run --filter client build
bun run --filter @sharkord/desktop build
```

Run the existing 0076–0079 mixed-room smoke and capture lifecycle suites. With
local test accounts and disposable profiles, exercise signed URL valid/invalid/
expired cases and refresh after permission loss. Use Electron integration tests
for current and stale frame requests, shell-only actions, foreign-origin
navigation and capture selection after a server switch, including the legacy
Sharkord client. Verify unchanged device grants, settings persistence, restrictive
POSIX modes, and actual Windows filesystem/ACL behavior. Review auth, media
proxy, plugin and IPC boundaries with negative tests before 0088/0089 sign-off.
Keep the roadmap open until the remaining audit findings and hardware/integration
checks are resolved; this patch is not a security certification.
