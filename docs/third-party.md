# Third-party parts

What Vibekord ships besides its own code, where it comes from, and what is open before a
stable release. The MIT license of the project does not cover these parts.

| Part | Origin | Open |
| --- | --- | --- |
| Sharkord | Original project, MIT, see [LICENSE](../LICENSE) | Keep the copyright notice in source and packages |
| RNNoise | `@jitsi/rnnoise-wasm@0.2.1`, Jitsi `cb529a59a8478fe604e57986fc96afdaecfa6fb7`, Xiph RNNoise `372f7b4b76cde4ca1ec4605353dd17898a99de38`. With the two adaptations and the added worklet this gives the shipped bundle byte for byte, SHA-256 `2304d59324d653ccc5bfbffad957582882f066eafe205783ecff51cb92622db2`. Both licenses are in `apps/client/public/rnnoise` | Notices of the model and Emscripten |
| DeepFilterNet | `@workadventure/noise-suppression@0.2.0`. The model equals DeepFilterNet v0.5.6. The WASM equals the WorkAdventure fork `7e00a1b7522f044a31776fddc249a97a98de94ed`, built from DeepFilterNet `d375b2d8309e0935d165700c91da9de862a99c31` with a patched tract. The [maintainer confirmed](https://github.com/Rikorose/DeepFilterNet/commit/7b14b895fe7fc42cab72b4a4c1e49c982bd6404b) that the license covers the model. The notices are in the public assets of the client | Notices of the Rust dependencies in the WASM |
| OBS / libobs | [GPL](https://github.com/obsproject/obs-studio/blob/master/COPYING), linked by the native capture helper and bundled with its modules in packages. External OBS over WHIP is not affected | Exact revisions, licenses and matching source for the helper, modules and libraries in every package |
| Electron, mediasoup worker, venmic, system libraries | Versions in `bun.lock` and the packaging workflows | Collect the notices from the finished packages |
| ws | `ws@8`, MIT, built into the desktop app for plugin tunnels | Include its license in the packages |
| GameDig | The names of the games in `apps/server/src/helpers/game-names.ts` come from [node-gamedig](https://github.com/gamedig/node-gamedig), MIT | Include its license in the packages |
| Garage of shared services | Own render, the scenes on the screens are drawn by us | None |
| Icons of games | Loaded by the server from Steam or SteamGridDB while it runs, not shipped | None |
| DTLN | Removed, old files are still in the Git history | Keep the attribution for old releases |

- Do not edit the RNNoise bundle or remove its source.
- A package in the lockfile is not necessarily shipped, and one that looks unused can be
  loaded on demand. Check the built files before removing it.
- `packages/scripts/src/audit-distribution.py` lists versions, licenses and hashes of a
  build. It does not replace the review of the licenses.
