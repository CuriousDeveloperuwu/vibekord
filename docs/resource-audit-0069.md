# 0069 — Resource and leak measurements

The external Linux sampler is opt-in and does not change application behavior,
protocols, permissions or production metrics. It uses Python 3's standard library.
Windows and macOS resource collection are not implemented by this tool.

## Procedure (Arch/CachyOS)

Record the exact revision, OS/kernel, Electron/Chromium, OBS/libobs, browser,
GPU/driver, session type, test topology, resolution/FPS/codec, bitrate and workload.
Choose actual long-lived process roots (use a local process viewer, not a name
match): Electron main process, server (including its mediasoup workers), and
external OBS if used. Managed libobs should already be under the desktop tree;
never specify it as an additional overlapping root. Run the server sampler on
the server host if it is remote. Use independent files for different hosts.

In one terminal (fish), set the actual PIDs in `client_pid` and `server_pid`:

```fish
set audit_dir (mktemp -d)
printf 'idle:0\n' > $audit_dir/phase
printf 'Audit directory: %s\n' $audit_dir
python packages/scripts/src/resource-audit.py sample --root client=$client_pid --root server=$server_pid --phase-file $audit_dir/phase --out $audit_dir/samples.jsonl --seconds 3600 --interval 2 --pss
```

Add `--root obs=$obs_pid` for standalone OBS, and `--nvidia` on NVIDIA hosts.
Drop the server root if it lives on another host. In a second terminal, set
`audit_dir` to the printed directory, then update the marker atomically:

```fish
printf 'active:1\n' > $audit_dir/phase.tmp; and mv $audit_dir/phase.tmp $audit_dir/phase
# After stopping the stream/call:
printf 'cooldown:1\n' > $audit_dir/phase.tmp; and mv $audit_dir/phase.tmp $audit_dir/phase
```

Keep an idle baseline for at least 60 seconds; then repeat at least ten
identical active/cooldown cycles (e.g. 60 seconds active, 60 seconds cooldown).
Increment the marker number for every cycle. Repeat with microphone only,
Chromium screen share, managed OBS, external OBS and multiple received streams.
For sustained-load and leak investigations include a 30–60 minute call, with
reconnect and device/source switches in separate runs. Stop collection with
Ctrl+C or the duration limit. Each completed sample is flushed to disk.

```fish
python packages/scripts/src/resource-audit.py report $audit_dir/samples.jsonl > $audit_dir/summary.json
python packages/scripts/src/resource-audit-test.py
```

Use the report's per-phase peak RSS and median of the last five samples. Compare
successive cooldown deltas against `idle:0`; inspect retained process counts,
PSS and device-wide VRAM. Require the complete window and live root for a
process-memory delta. A repeated positive trend merits investigation, but cache,
allocator behavior and unrelated GPU load can also explain retained memory.
Do not require that every byte is returned immediately after a share.

## Measurement semantics and limits

- CPU is percent of a logical core (200% = two cores), not percent of the whole
  machine. Samples with process churn are lower-bound observations; the summary
  excludes them. Short-lived processes between samples cannot be counted.
- RSS sums resident pages, including shared pages multiple times. Optional PSS
  apportions shared pages, and is null when even one selected process is
  unreadable. Reading smaps_rollup may be expensive; use the same setting for
  every comparison. No process names, command lines or media are exported.
- The sampler tracks PID plus start time, remembers observed live descendants
  across reparenting, and refuses overlapping trees. It cannot discover an
  orphan that was never observed or an independently launched worker outside
  the explicit roots. Restart the sampler for a new root after an app restart.
  Permission restrictions and process races can hide entries.
- AMD sysfs and opt-in NVIDIA nvidia-smi expose **device-wide** busy and VRAM
  usage, not per-process GPU or hardware encoder/decoder utilization. Unsupported
  values are absent or null, never fabricated zeros. Intel GPU, other drivers,
  engine-specific utilization and Windows need external tools. Do not sum cards
  across backends; a device can be represented twice. Record vendor-tool
  samples separately when necessary. GPU polling has its own overhead.
- Correlate with the 0059/0067 benchmark, native helper diagnostics, server
  metrics (producer/consumer count, worker memory, event-loop lag), and OS
  tools. Electron's GPU-process CPU usage is not GPU utilization.
- Record sampler duration/interval, actual elapsed timestamps, missed intervals,
  workload and other running GPU apps. Keep idle and cooldown conditions the
  same; compare identical profiles on each device. If a root exits unexpectedly,
  investigate rather than treating zero RSS as proof of leak-free operation.

## Evidence and acceptance

The isolated test suite covers proc-stat parsing, process-tree churn, reparenting,
PID reuse, overlap, missing PSS, unavailable GPU data, phase markers and cooldown
comparisons. A local Linux process-tree sample/report smoke test was run. Actual
Vibekord/mediasoup/OBS runs, GPU/VRAM data, Windows profiling and leak conclusions
are pending. No claim of resource improvement or absence of leaks is made.
