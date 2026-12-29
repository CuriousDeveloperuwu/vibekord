// SPDX-License-Identifier: GPL-2.0-or-later
#include "capture-smoke.h"
#include "capture-profile.h"
#include "hardware-encoders.h"
#include "luma-range-sample.h"
#include "managed-input.h"
#include "managed-switch-command.h"
#include <functional>
#include "progress-watchdog.h"
#include "preview-packets.h"

#include <obs.h>
#include <obs-output.h>
#include <obs-encoder.h>
#include <util/platform.h>
#include <graphics/vec2.h>
#include <graphics/vec4.h>
#ifdef _WIN32
#include "windows-monitor-picker.h"
#include "windows-capture-source.h"
#include "windows-process-audio.h"
#else
#include <glib.h>
#include "portal-selection.h"
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <charconv>
#include <csignal>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <new>
#include <thread>
#include <utility>

namespace {
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

volatile std::sig_atomic_t interrupted = 0;
void stopSignal(int) { interrupted = 1; }

class StopSignals {
public:
    StopSignals()
    {
        interrupted = 0;
        oldInt_ = std::signal(SIGINT, stopSignal);
        if (oldInt_ == SIG_ERR) throw std::runtime_error("Cannot install SIGINT handler");
        oldTerm_ = std::signal(SIGTERM, stopSignal);
        if (oldTerm_ == SIG_ERR) {
            std::signal(SIGINT, oldInt_);
            throw std::runtime_error("Cannot install SIGTERM handler");
        }
    }
    ~StopSignals()
    {
        std::signal(SIGINT, oldInt_);
        std::signal(SIGTERM, oldTerm_);
    }
    StopSignals(const StopSignals&) = delete;
    StopSignals& operator=(const StopSignals&) = delete;
private:
    using Handler = void (*)(int);
    Handler oldInt_ = nullptr;
    Handler oldTerm_ = nullptr;
};

void pumpPortal()
{
    // GDBus callbacks are delivered through the GLib main context, not the
    // Wayland display socket. Keep servicing it while waiting and measuring.
#ifdef _WIN32
    pumpWindowsGameCapture();
#else
    for (unsigned i = 0; i < 32 && g_main_context_iteration(nullptr, FALSE); ++i) {}
#endif
    std::this_thread::sleep_for(10ms);
}

bool stopRequested(bool managed)
{
    return interrupted || (managed && managedInputStopped(managedStdin));
}

struct ManagedCancelled {};

void checkStop(bool managed = false)
{
    if (!stopRequested(managed)) return;
    if (managed) throw ManagedCancelled{};
    throw std::runtime_error("Capture interrupted");
}

const char* captureType()
{
#ifdef _WIN32
    constexpr const char* requested = "monitor_capture";
#else
    constexpr const char* requested = "pipewire-screen-capture-source";
#endif
    const char* id = nullptr;
    for (size_t i = 0; obs_enum_input_types(i, &id); ++i) {
        if (id && std::string_view(id) == requested) return requested;
    }
    throw std::runtime_error("Required capture source is not registered");
}

// Public scenes have an additional strong reference from the main canvas
// (SCENE_REF in libobs 32+). Remove the scene from that canvas while modules
// and the graphics context are still alive, then release our own reference.
void removeScene(obs_scene_t* scene)
{
    obs_source_remove(obs_scene_get_source(scene));
    obs_scene_release(scene);
}

class SceneOutput {
public:
    explicit SceneOutput(obs_scene_t* scene) { obs_set_output_source(0, obs_scene_get_source(scene)); }
    ~SceneOutput() { obs_set_output_source(0, nullptr); }
    SceneOutput(const SceneOutput&) = delete;
    SceneOutput& operator=(const SceneOutput&) = delete;
};

// A diagnostic raw-video subscription deliberately reads back composed NV12
// frames. It is not the eventual GPU-texture encoding path. No image, hash,
// portal token or source name is written to disk or sent over the network.
struct FrameStats {
    uint32_t width = 0;
    uint32_t height = 0;
    std::atomic<uint64_t> frames{0};
    std::atomic<uint64_t> changes{0};
    std::atomic<uint64_t> visibleFrames{0};
    std::atomic<uint64_t> lumaSamples{0};
    std::atomic<uint64_t> belowBlack{0};
    std::atomic<uint64_t> atBlack{0};
    std::atomic<uint64_t> atWhite{0};
    std::atomic<uint64_t> aboveWhite{0};
    // Only the video callback thread accesses these two fields.
    bool previous = false;
    uint64_t previousHash = 0;
};

void onFrame(void* opaque, video_data* frame)
{
    auto& stats = *static_cast<FrameStats*>(opaque);
    if (!frame || !frame->data[0] || frame->linesize[0] < stats.width) return;
    uint64_t hash = 14695981039346656037ULL;
    bool visible = false;
    LumaRangeSample luma;
    // Sample a fixed grid of luma values; avoid a full-frame CPU scan.
    for (uint32_t y = 8; y < stats.height; y += 16) {
        const auto* row = frame->data[0] + static_cast<size_t>(y) * frame->linesize[0];
        for (uint32_t x = 8; x < stats.width; x += 16) {
            const auto value = row[x];
            luma.observe(value);
            visible = visible || value > 24; // above limited-range black
            hash = (hash ^ value) * 1099511628211ULL;
        }
    }
    // Aggregate once per frame. This is the existing raw diagnostic only;
    // no histogram or CPU readback is added to the encoded stream.
    stats.lumaSamples += luma.samples;
    stats.belowBlack += luma.belowBlack;
    stats.atBlack += luma.atBlack;
    stats.atWhite += luma.atWhite;
    stats.aboveWhite += luma.aboveWhite;
    if (stats.previous && hash != stats.previousHash) ++stats.changes;
    stats.previous = true;
    stats.previousHash = hash;
    if (visible) ++stats.visibleFrames;
    ++stats.frames;
}

class RawSubscription {
public:
    explicit RawSubscription(FrameStats& stats) : stats_(stats)
    {
        obs_add_raw_video_callback(nullptr, onFrame, &stats_);
    }
    ~RawSubscription() { obs_remove_raw_video_callback(onFrame, &stats_); }
    RawSubscription(const RawSubscription&) = delete;
    RawSubscription& operator=(const RawSubscription&) = delete;
private:
    FrameStats& stats_;
};

// Time from the composed frame to its encoded packet. Only for diagnostics.
struct EncoderLatency {
    std::atomic<uint64_t> packets{0};
    std::atomic<uint64_t> totalUs{0};
    std::atomic<uint64_t> maxUs{0};

    void observe(int64_t frameUs)
    {
        const auto nowUs = static_cast<int64_t>(os_gettime_ns() / 1000);
        if (frameUs <= 0 || nowUs < frameUs) return;
        const auto latency = static_cast<uint64_t>(nowUs - frameUs);
        packets.fetch_add(1, std::memory_order_relaxed);
        totalUs.fetch_add(latency, std::memory_order_relaxed);
        // one encoder thread writes, so no exchange loop is needed
        if (latency > maxUs.load(std::memory_order_relaxed))
            maxUs.store(latency, std::memory_order_relaxed);
    }
};

// OBS retains the same encoder for WHIP and the optional local packet sink.
struct PacketSink {
    obs_output_t* output;
    std::shared_ptr<PreviewPackets> preview;
    std::shared_ptr<EncoderLatency> latency;
    std::atomic<uint64_t> bytes{0};
};

// Only the helper control thread creates outputs. The callback owns its
// reference separately so encoder teardown cannot outlive the queue.
std::shared_ptr<PreviewPackets> nextPreviewSink;
std::shared_ptr<EncoderLatency> nextLatencySink;

void registerPacketSink()
{
    obs_output_info info{};
    info.id = "vibekord_packet_smoke";
    info.flags = OBS_OUTPUT_VIDEO | OBS_OUTPUT_ENCODED;
    info.get_name = [](void*) { return "Vibekord diagnostic packet sink"; };
    info.create = [](obs_data_t*, obs_output_t* output) -> void* {
        return new (std::nothrow) PacketSink{output, std::exchange(nextPreviewSink, {}),
            std::exchange(nextLatencySink, {})};
    };
    info.destroy = [](void* data) { delete static_cast<PacketSink*>(data); };
    info.start = [](void* data) {
        auto* output = static_cast<PacketSink*>(data)->output;
        return obs_output_can_begin_data_capture(output, 0) &&
               obs_output_initialize_encoders(output, 0) &&
               obs_output_begin_data_capture(output, 0);
    };
    info.stop = [](void* data, uint64_t) {
        obs_output_end_data_capture(static_cast<PacketSink*>(data)->output);
    };
    info.encoded_packet = [](void* data, encoder_packet* packet) {
        if (packet && packet->type == OBS_ENCODER_VIDEO) {
            auto& sink = *static_cast<PacketSink*>(data);
            sink.bytes.fetch_add(packet->size, std::memory_order_relaxed);
            if (sink.latency) sink.latency->observe(packet->sys_dts_usec);
            if (sink.preview && packet->timebase_den > 0) {
                try {
                    const auto timestamp = static_cast<int64_t>(
                        packet->pts * (1000000.0 * packet->timebase_num / packet->timebase_den));
                    sink.preview->push(packet->data, packet->size, timestamp, packet->keyframe);
                } catch (const std::bad_alloc&) {
                    // preview allocation must never interrupt the encoder callback
                }
            }
        }
    };
    info.get_total_bytes = [](void* data) -> uint64_t {
        return static_cast<PacketSink*>(data)->bytes.load(std::memory_order_relaxed);
    };
    info.encoded_video_codecs = "h264;av1";
    obs_register_output(&info);
}

void releaseOutput(obs_output_t* output)
{
    if (obs_output_active(output)) obs_output_force_stop(output);
    obs_output_release(output);
}

std::unique_ptr<obs_output_t, decltype(&releaseOutput)>
startPreviewOutput(obs_encoder_t* encoder, const std::shared_ptr<PreviewPackets>& preview)
{
    nextPreviewSink = preview;
    std::unique_ptr<obs_output_t, decltype(&releaseOutput)> output(
        obs_output_create("vibekord_packet_smoke", "Vibekord local preview", nullptr, nullptr), releaseOutput);
    nextPreviewSink.reset();
    if (output) {
        obs_output_set_video_encoder(output.get(), encoder);
        if (!obs_output_start(output.get())) output.reset();
    }
    return output;
}

struct WhipSignals {
    std::atomic<bool> started{false};
    std::atomic<bool> stopped{false};
    std::atomic<int> code{0};
};

void onWhipStart(void* opaque, calldata_t*)
{
    static_cast<WhipSignals*>(opaque)->started.store(true);
}

void onWhipStop(void* opaque, calldata_t* data)
{
    auto& signals = *static_cast<WhipSignals*>(opaque);
    signals.code.store(static_cast<int>(calldata_int(data, "code")));
    signals.stopped.store(true);
}

#ifndef _WIN32
extern bool portalAudioApproved;
#endif

// Use only the virtual source created by the desktop's shared PipeWire
// patch bay. PulseAudio compatibility is provided by pipewire-pulse.
// Never let an unavailable device fall back to the default microphone.
class NativeAudio {
public:
    explicit NativeAudio(bool managed)
    {
#ifdef _WIN32
        (void)managed;
        registerWindowsProcessAudioSource();

#endif
        std::unique_ptr<obs_data_t, decltype(&obs_data_release)> encoderSettings(obs_data_create(), obs_data_release);
        if (!encoderSettings) throw std::runtime_error("Cannot allocate Opus settings");
        obs_data_set_int(encoderSettings.get(), "bitrate", 128);
        encoder_.reset(obs_audio_encoder_create("ffmpeg_opus", "Vibekord Opus", encoderSettings.get(), 0, nullptr));
        if (!encoder_) throw std::runtime_error("Cannot create Opus encoder");
        obs_encoder_set_audio(encoder_.get(), obs_get_audio());
#ifdef _WIN32
        routeWindowsAudio(managedSilentAudio ? "off" : managedApplicationAudio ? "application" : "system");
#else
        if (!managedPortalAudio || portalAudioApproved) {
            try { routePortalAudio(managed); }
            catch (...) { if (!managedPortalAudio) throw; }
        }
#endif
    }
    ~NativeAudio()
    {
#ifdef _WIN32
        clearWindowsAudio();
#else
        clearPortalAudio();
#endif
    }
#ifdef _WIN32
    void clearWindowsAudio() {
        obs_set_output_source(1, nullptr);
        processAudio_.reset();
        if (source_) {
            obs_source_remove_audio_capture_callback(source_.get(), onAudio, this);
            source_.reset();
        }
    }
    std::string_view windowsAudioMode() const { return windowsMode_; }
    void routeWindowsAudio(std::string_view mode) {
        clearWindowsAudio();
        windowsMode_ = "off";
        if (mode == "application") windowsMode_ = "application";
        if (mode == "system") windowsMode_ = "system";
        if (mode == "off") return;
        try {
            std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
            if (!settings) return;
            unsigned long excludedPid = 0;
            if (mode == "application") {
                source_.reset(obs_source_create_private(windowsProcessAudioSourceId, "Vibekord application audio", settings.get()));
            } else if (mode == "system") {
                // set by the desktop app where Windows can leave a process out
                if (const char* pid = std::getenv("VIBEKORD_OWN_AUDIO_PID")) excludedPid = std::strtoul(pid, nullptr, 10);
                obs_data_set_string(settings.get(), "device_id", "default");
                if (excludedPid) source_.reset(obs_source_create_private(windowsProcessAudioSourceId, "Vibekord system audio", settings.get()));
                else source_.reset(obs_source_create_private("wasapi_output_capture", "Vibekord system audio", settings.get()));
            }
            if (!source_) return;
            obs_source_set_audio_mixers(source_.get(), 1);
            obs_source_add_audio_capture_callback(source_.get(), onAudio, this);
            if (mode == "application" || excludedPid) processAudio_ = std::make_unique<WindowsProcessAudio>(source_.get(), excludedPid);
            obs_set_output_source(1, source_.get());
        } catch (...) {
            clearWindowsAudio();
            std::cout << "managed\tapp-audio-unavailable\n" << std::flush;
        }
    }
#endif
#ifndef _WIN32
    void clearPortalAudio() {
        obs_set_output_source(1, nullptr);
        if (source_) {
            obs_source_remove_audio_capture_callback(source_.get(), onAudio, this);
            source_.reset();
        }
    }
    void routePortalAudio(bool managed, bool initiallyMuted = false) {
        clearPortalAudio();
        constexpr std::string_view device = "vencord-screen-share";
        bool found = false;
        const auto deadline = Clock::now() + 5s;
        while (!found && Clock::now() < deadline) {
            checkStop(managed);
            std::unique_ptr<obs_properties_t, decltype(&obs_properties_destroy)> props(
                obs_get_source_properties("pulse_input_capture"), obs_properties_destroy);
            auto* list = props ? obs_properties_get(props.get(), "device_id") : nullptr;
            if (list) {
                for (size_t i = 0; i < obs_property_list_item_count(list); ++i) {
                    const char* id = obs_property_list_item_string(list, i);
                    if (id && device == id) { found = true; break; }
                }
            }
            if (!found) {
                pumpPortal();
                std::this_thread::sleep_for(90ms);
            }
        }
        if (!found) throw std::runtime_error("PipeWire virtual audio source not found; no microphone fallback");
        std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
        if (!settings) throw std::runtime_error("Cannot allocate audio settings");
        obs_data_set_string(settings.get(), "device_id", device.data());
        source_.reset(obs_source_create_private("pulse_input_capture", "Vibekord share audio", settings.get()));
        if (!source_) throw std::runtime_error("Cannot create native audio source");
        obs_source_set_muted(source_.get(), initiallyMuted);
        obs_source_set_audio_mixers(source_.get(), 1);
        obs_source_add_audio_capture_callback(source_.get(), onAudio, this);
        obs_set_output_source(1, source_.get());
    }
#endif
    void waitForSamples(bool managed)
    {
#ifdef _WIN32
        // A silent application may have no samples; require a successfully
        // initialized process-loopback client rather than audible playback.
        if (processAudio_) {
            const auto deadline = Clock::now() + 8s;
            while (!processAudio_->ready() && !processAudio_->failed() && Clock::now() < deadline) {
                checkStop(managed);
                pumpPortal();
            }
            if (!processAudio_->ready()) {
                clearWindowsAudio();
                std::cout << "managed\tapp-audio-unavailable\n" << std::flush;
            }
        }
        checkStop(managed);
#else
        if (!managedPortalAudio) {
            const auto deadline = Clock::now() + 5s;
            while (!hasSamples_.load() && Clock::now() < deadline) {
                checkStop(managed);
                pumpPortal();
            }
            if (!hasSamples_.load()) throw std::runtime_error("Virtual audio source delivered no samples; start playback and retry");
        }
#endif
        std::cout << "managed\taudio-enabled\n" << std::flush;
    }
    NativeAudio(const NativeAudio&) = delete;
    NativeAudio& operator=(const NativeAudio&) = delete;
    obs_encoder_t* encoder() const { return encoder_.get(); }
    bool hasSamples() const { return hasSamples_.load(); }
    // the loudest sample since the last call, a silent share is hard to explain without it
    long takePeakDbfs() { return std::lround(20.0f * std::log10(std::clamp(peak_.exchange(0.0f), 0.00001f, 1.0f))); }
    void muteForSourceLoss(bool muted) {
        if (source_) obs_source_set_muted(source_.get(), muted);
    }
private:
    static void onAudio(void* opaque, obs_source_t*, const audio_data* data, bool)
    {
        if (!data || !data->frames) return;
        auto* audio = static_cast<NativeAudio*>(opaque);
        audio->hasSamples_.store(true);
        float peak = audio->peak_.load();
        for (const auto* plane : data->data) {
            if (!plane) continue;
            const auto* samples = reinterpret_cast<const float*>(plane);
            for (uint32_t frame = 0; frame < data->frames; ++frame) peak = std::max(peak, std::abs(samples[frame]));
        }
        audio->peak_.store(peak);
    }
    std::atomic<bool> hasSamples_{false};
    std::atomic<float> peak_{0.0f};
#ifdef _WIN32
    std::unique_ptr<WindowsProcessAudio> processAudio_;
    std::string_view windowsMode_ = "off";
#endif
    std::unique_ptr<obs_source_t, decltype(&obs_source_release)> source_{nullptr, obs_source_release};
    std::unique_ptr<obs_encoder_t, decltype(&obs_encoder_release)> encoder_{nullptr, obs_encoder_release};
};

#ifndef _WIN32
PortalSelection* activePortalSelection = nullptr;
bool portalAudioApproved = false;

bool approvePortalAudio(const PortalSelection& selection) {
    const auto kind = selection.source() == PortalSelection::Source::Monitor ? "monitor" :
        selection.source() == PortalSelection::Source::Window ? "window" : "unknown";
    managedSwitchCommands = true;
    std::cout << "managed\tportal-audio\t" << kind << '\t' << selection.appId() << '\t' << selection.nodeId() << '\n' << std::flush;
    const auto deadline = Clock::now() + 40s;
    while (Clock::now() < deadline && !stopRequested(true)) {
        if (managedCommand) {
            const auto response = std::exchange(managedCommand, std::nullopt).value();
            if (response == "portal-audio\tok") return true;
            if (response == "portal-audio\toff") return false;
            throw ManagedCancelled{};
        }
        pumpPortal();
    }
    // do not accept a late response as a streaming command.
    throw ManagedCancelled{};
}
struct PortalStage {
    PortalSelection selection;
    std::unique_ptr<obs_source_t, decltype(&obs_source_release)> source{nullptr, obs_source_release};
    std::unique_ptr<obs_scene_t, decltype(&removeScene)> scene{nullptr, removeScene};
    std::unique_ptr<obs_sceneitem_t, decltype(&obs_sceneitem_remove)> item{nullptr, obs_sceneitem_remove};
    bool showing = false;
    bool output = false;
    ~PortalStage() {
        if (output) obs_set_output_source(0, nullptr);
        if (showing) obs_source_dec_showing(source.get());
    }
    bool open() {
        std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
        if (!settings) return false;
        obs_data_set_bool(settings.get(), "ShowCursor", true);
        source.reset(obs_source_create_private(captureType(), "Vibekord selected portal source", settings.get()));
        if (!source) return false;
        obs_source_inc_showing(source.get());
        showing = true;
        static unsigned sceneSequence = 0;
        const auto name = "Vibekord portal replacement " + std::to_string(++sceneSequence);
        scene.reset(obs_scene_create(name.c_str()));
        if (!scene) return false;
        item.reset(obs_scene_add(scene.get(), source.get()));
        if (!item) return false;
        obs_video_info video{};
        if (!obs_get_video_info(&video)) return false;
        vec2 bounds{};
        vec2_set(&bounds, static_cast<float>(video.base_width), static_cast<float>(video.base_height));
        obs_sceneitem_set_bounds_type(item.get(), OBS_BOUNDS_SCALE_INNER);
        obs_sceneitem_set_bounds_alignment(item.get(), OBS_ALIGN_CENTER);
        obs_sceneitem_set_alignment(item.get(), OBS_ALIGN_TOP | OBS_ALIGN_LEFT);
        obs_sceneitem_set_bounds(item.get(), &bounds);
        return true;
    }
    bool ready() const {
        return obs_source_get_width(source.get()) && obs_source_get_height(source.get());
    }
    void commit() {
        obs_set_output_source(0, obs_scene_get_source(scene.get()));
        output = true;
        obs_source_dec_showing(source.get());
        showing = false;
    }
};
#endif

void runWhipSmoke(obs_encoder_t* encoder, obs_source_t* source, const char* token, bool managed, uint32_t maximumBitrate, bool withAudio, const char* endpoint,
    const std::function<void()>& retireInitialSource)
{
#ifdef _WIN32
    (void)retireInitialSource;
#endif
    std::unique_ptr<NativeAudio> audio;
    if (withAudio) {
        audio = std::make_unique<NativeAudio>(managed);
        audio->waitForSamples(managed);
    }
    // The managed helper only receives a loopback relay port. The relay
    // validates the remote origin, TLS and Location; OBS never receives the
    // remote bearer. The original CLI smoke test still uses the local server.
    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
    if (!settings) throw std::runtime_error("Cannot allocate WHIP settings");
    obs_data_set_string(settings.get(), "server", endpoint);
    obs_data_set_string(settings.get(), "bearer_token", token);
    std::unique_ptr<obs_service_t, decltype(&obs_service_release)> service(
        obs_service_create("whip_custom", "Vibekord WHIP service", settings.get(), nullptr), obs_service_release);
    if (!service) throw std::runtime_error("Cannot create WHIP service");
    // Callback state outlives the output, including its asynchronous teardown.
    WhipSignals signals;
    std::unique_ptr<obs_output_t, decltype(&releaseOutput)> output(
        obs_output_create(audio ? "whip_output" : "whip_output_video", "Vibekord WHIP output", nullptr, nullptr), releaseOutput);
    if (!output) throw std::runtime_error("Cannot create WHIP output");
    auto* handler = obs_output_get_signal_handler(output.get());
    signal_handler_connect(handler, "start", onWhipStart, &signals);
    signal_handler_connect(handler, "stop", onWhipStop, &signals);
    obs_output_set_service(output.get(), service.get());
    obs_output_set_video_encoder(output.get(), encoder);
    if (audio) obs_output_set_audio_encoder(output.get(), audio->encoder(), 0);
    // Tokens are single-use: never allow OBS to retry the POST automatically.
    obs_output_set_reconnect_settings(output.get(), 0, 0);
    checkStop(managed);
    std::cout << "whip\tconnecting to WHIP\n" << std::flush;
    // The output reads the bitrate for its pacing once while it connects. The encoder has to
    // exist before that, so that it keeps its own bitrate.
    if (!obs_output_initialize_encoders(output.get(), 0)) throw std::runtime_error("WHIP encoder initialization failed");
    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> pacedSettings(
        obs_encoder_get_settings(encoder), obs_data_release);
    const auto encoderBitrate = obs_data_get_int(pacedSettings.get(), "bitrate");
    obs_data_set_int(pacedSettings.get(), "bitrate", whipPacingSetting(maximumBitrate));
    if (!obs_output_start(output.get())) throw std::runtime_error("WHIP start rejected; see libobs log");
    // WHIP start is asynchronous. Wait for the start/stop signal, not just
    // obs_output_start's return value. Do not stop a still-negotiating output
    // solely on SIGINT; let the HTTP request finish first.
    const auto connectDeadline = Clock::now() + 25s;
    while (!signals.started.load() && !signals.stopped.load() && Clock::now() < connectDeadline) {
        pumpPortal();
    }
    if (!signals.started.load() || signals.stopped.load()) {
        throw std::runtime_error("WHIP negotiation failed or timed out; stop code " + std::to_string(signals.code.load()));
    }
    obs_data_set_int(pacedSettings.get(), "bitrate", encoderBitrate);
    checkStop(managed);
    const auto firstPacketDeadline = Clock::now() + 15s;
    while ((!obs_output_get_total_bytes(output.get()) || obs_output_get_total_frames(output.get()) <= 0) &&
           !signals.stopped.load() && Clock::now() < firstPacketDeadline) {
        checkStop(managed);
        pumpPortal();
    }
    if (signals.stopped.load() || !obs_output_get_total_bytes(output.get()) || obs_output_get_total_frames(output.get()) <= 0) {
        throw std::runtime_error("WHIP delivered no video; see libobs/server log");
    }
    if (managed) {
#ifdef _WIN32
        managedSwitchCommands = std::string_view(obs_source_get_id(source)) == windowsCaptureSourceId;
#else
        managedSwitchCommands = !withAudio || managedPortalAudio;
#endif
        managedBitrateCommands = (obs_encoder_get_caps(encoder) & OBS_ENCODER_CAP_DYN_BITRATE) != 0;
        if (managedBitrateCommands) {
            std::unique_ptr<obs_data_t, decltype(&obs_data_release)> encoderSettings(
                obs_encoder_get_settings(encoder), obs_data_release);
            std::cout << "managed\tbitrate-ready\t" << obs_data_get_int(encoderSettings.get(), "bitrate") << '\n' << std::flush;
        }
        if (managedSwitchCommands) std::cout << "managed\tsource-switch-ready\n" << std::flush;
    }
    std::cout << (managed ? "managed\tstreaming\n" :
                            "whip\tvideo sending; watch from another Vibekord client for 30 seconds\n")
              << std::flush;
    std::shared_ptr<PreviewPackets> preview;
    std::optional<PreviewPipeWriter> previewWriter;
    std::unique_ptr<obs_output_t, decltype(&releaseOutput)> previewOutput(nullptr, releaseOutput);
    if (managed) {
        preview = std::make_shared<PreviewPackets>();
        previewOutput = startPreviewOutput(encoder, preview);
        if (previewOutput) previewWriter.emplace(*preview);
    }
    const auto started = Clock::now();
    const auto initialBytes = obs_output_get_total_bytes(output.get());
    const auto initialAttempted = obs_get_total_frames();
    const auto initialLagged = obs_get_lagged_frames();
    bool audioSamplesLogged = false;
    auto audioPeakAt = Clock::now() + 5s;
    // managed progress feeds the live FPS display
    const auto reportInterval = managed ? 1s : 5s;
    auto reportAt = started + reportInterval;
    auto sampleAt = started + 1s;
    uint32_t reportedWidth = 0, reportedHeight = 0;
    auto geometryAt = started;
    const auto initialFrames = obs_output_get_total_frames(output.get());
    ProgressWatchdog progress(started, static_cast<uint64_t>(initialFrames), initialBytes);
    bool sourceLost = false;
    bool portalClosed = false;
#ifndef _WIN32
    std::unique_ptr<PortalStage> activePortal;
#endif
    while ((managed || Clock::now() - started < 30s) && !stopRequested(managed)) {
        pumpPortal();
        if (managedCommand) {
            const auto line = std::exchange(managedCommand, std::nullopt).value();
            constexpr std::string_view bitratePrefix = "bitrate\t";
            if (managedBitrateCommands && line.compare(0, bitratePrefix.size(), bitratePrefix) == 0) {
                const auto value = std::string_view(line).substr(bitratePrefix.size());
                unsigned bitrate = 0;
                const auto result = std::from_chars(value.data(), value.data() + value.size(), bitrate);
                if (result.ec != std::errc{} || result.ptr != value.data() + value.size() ||
                    bitrate < 500 || bitrate > 65535) throw ManagedCancelled{};
                std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(
                    obs_encoder_get_settings(encoder), obs_data_release);
                obs_data_set_int(settings.get(), "bitrate", bitrate);
                obs_data_set_int(settings.get(), "max_bitrate", bitrate);
                obs_encoder_update(encoder, settings.get());
                std::cout << "managed\tbitrate-updated\t" << bitrate << '\n' << std::flush;
            } else {
                if (!managedSwitchCommands) throw ManagedCancelled{};
                const auto request = managed_switch::parse(line);
                if (!request || (!audio && request->audio != "off")) throw ManagedCancelled{};
                bool switched = false;
                bool cancelled = false;
#ifdef _WIN32
                bool muted = false;
                const auto previousMode = audio ? audio->windowsAudioMode() : std::string_view("off");
                switched = switchWindowsCapture(request->target, request->game, request->audio == "application",
                    [&]() { return stopRequested(managed) || signals.stopped.load(); },
                    [&]() { pumpPortal(); },
                    [&]() {
                        if (audio) { audio->clearWindowsAudio(); muted = true; }
                    });
                if (audio && (switched || muted))
                    audio->routeWindowsAudio(switched ? request->audio : previousMode);
#else
                if (request->target != "portal" || (audio && !managedPortalAudio)) throw ManagedCancelled{};
                auto candidate = std::make_unique<PortalStage>();
                const auto deadline = Clock::now() + 60s;
                if (candidate->open()) {
                    while (!stopRequested(managed) && !signals.stopped.load() && Clock::now() < deadline) {
                        pumpPortal();
                        const auto selectionResult = candidate->selection.result();
                        if (selectionResult != PortalSelection::Result::Waiting) {
                            cancelled = selectionResult == PortalSelection::Result::Cancelled;
                            break;
                        }
                        if (candidate->ready() && !stopRequested(managed) && !signals.stopped.load()) {
                            if (audio && managedPortalAudio) {
                                audio->clearPortalAudio();
                                const bool approved = approvePortalAudio(candidate->selection);
                                if (approved) {
                                    try { audio->routePortalAudio(true, true); }
                                    catch (...) { audio->clearPortalAudio(); }
                                }
                            }
                            if (candidate->selection.closed()) {
                                if (audio) audio->clearPortalAudio();
                                break;
                            }
                            candidate->commit();
                            activePortalSelection = &candidate->selection;
                            source = candidate->source.get();
                            if (activePortal) activePortal->output = false;
                            else retireInitialSource();
                            activePortal = std::move(candidate);
                            if (audio) audio->muteForSourceLoss(false);
                            switched = true;
                            break;
                        }
                    }
                }
#endif
                const std::string reply = "managed\tsource-switch\t" + std::string(request->id) +
                    (switched ? "\tok\n" : cancelled ? "\tcancelled\n" : "\tfailed\n");
                std::cout << reply << std::flush;
            }
        }
        if (managed && audio && !audioSamplesLogged && audio->hasSamples()) {
            audioSamplesLogged = true;
            std::cout << "managed\taudio-samples\n" << std::flush;
        }
#ifndef _WIN32
        if (managed && audio && Clock::now() >= audioPeakAt) {
            audioPeakAt = Clock::now() + 5s;
            std::cout << ("managed\tapp-audio-peak\t" + std::to_string(audio->takePeakDbfs()) + '\n') << std::flush;
        }
#endif
        if (signals.stopped.load() || !obs_output_active(output.get())) {
            if (managed) std::cout << "managed\tfailure\twhip-stopped\t" << signals.code.load() << '\n' << std::flush;
            throw std::runtime_error("WHIP output stopped unexpectedly; stop code " + std::to_string(signals.code.load()));
        }
        if (!obs_encoder_active(encoder)) {
            if (managed) std::cout << "managed\tfailure\tencoder-inactive\t0\n" << std::flush;
            throw std::runtime_error("Video encoder stopped unexpectedly");
        }
        // The native capture source owns process observation and commits a
        // replacement only when WGC has opened it and reports dimensions.
        bool sourceActive = obs_source_active(source) && obs_source_get_width(source) && obs_source_get_height(source);
        bool closed = false;
#ifndef _WIN32
        closed = activePortalSelection && activePortalSelection->closed();
        if (closed) {
            if (!portalClosed) obs_set_output_source(0, nullptr);
            sourceActive = false;
        }
#endif
        const bool newlyClosed = closed && !portalClosed;
        portalClosed = closed;
        if (!sourceActive && !managed)
            throw std::runtime_error("Capture source became inactive or lost dimensions");
        if (managed && (sourceLost == sourceActive || newlyClosed)) {
            sourceLost = !sourceActive;
            if (audio) audio->muteForSourceLoss(sourceLost);
            if (sourceLost) {
                bool league = false;
#ifdef _WIN32
                league = windowsCaptureWaitingForLeagueClient();
#endif
                const char* reason = league ? "league" : "window";
#ifndef _WIN32
                if (activePortalSelection && activePortalSelection->closed()) reason = "portal-closed";
#endif
                std::cout << "managed\tsource-lost\t" << reason << '\n' << std::flush;
            } else std::cout << "managed\tsource-recovered\n" << std::flush;
        }
        const auto now = Clock::now();
        if (managed && sourceActive && now >= geometryAt) {
            geometryAt = now + 250ms;
            const auto width = obs_source_get_width(source);
            const auto height = obs_source_get_height(source);
            if (width && height && (width != reportedWidth || height != reportedHeight)) {
                reportedWidth = width;
                reportedHeight = height;
                std::cout << "source-size\t" << width << 'x' << height << '\n' << std::flush;
            }
        }
        if (now >= sampleAt) {
            const auto frames = obs_output_get_total_frames(output.get());
            const auto bytes = obs_output_get_total_bytes(output.get());
            const auto state = frames < 0 ? ProgressWatchdog::State::VideoStalled :
                progress.observe(now, static_cast<uint64_t>(frames), bytes);
            if (state != ProgressWatchdog::State::Healthy) {
                if (managed) {
                    const auto reason = state == ProgressWatchdog::State::VideoStalled ? "video-stalled" : "send-stalled";
                    std::cout << "managed\tfailure\t" << reason << "\t0\n" << std::flush;
                }
                throw std::runtime_error("WHIP encoded video or sent bytes stopped progressing");
            }
            sampleAt = now + 1s;
        }
        if (now >= reportAt) {
            const auto bytes = obs_output_get_total_bytes(output.get());
            std::cout << "whip-sent-bytes\t" << bytes << '\n';
            if (managed && bytes >= initialBytes) {
                const auto frames = obs_output_get_total_frames(output.get());
                if (frames >= initialFrames) {
                    std::cout << "managed\tprogress\t"
                              << std::chrono::duration_cast<std::chrono::milliseconds>(now - started).count()
                              << '\t' << frames - initialFrames
                              << '\t' << bytes - initialBytes
                              << '\t' << obs_get_total_frames() - initialAttempted
                              << '\t' << obs_get_lagged_frames() - initialLagged << '\n';
                }
            }
            std::cout << std::flush;
            reportAt = now + reportInterval;
        }
    }
    const auto elapsed = std::chrono::duration<double>(Clock::now() - started).count();
    const auto finalBytes = obs_output_get_total_bytes(output.get());
    const auto attempted = obs_get_total_frames() - initialAttempted;
    const auto lagged = obs_get_lagged_frames() - initialLagged;
    // WHIP resets its byte counter during stop. Snapshot it beforehand.
    if (managed) std::cout << "managed\tstopping\n" << std::flush;
    obs_output_stop(output.get());
    const auto stopDeadline = Clock::now() + 15s;
    while (!signals.stopped.load() && Clock::now() < stopDeadline) pumpPortal();
    if (!signals.stopped.load() || signals.code.load() != 0) {
        throw std::runtime_error("WHIP stop failed or timed out; code " + std::to_string(signals.code.load()));
    }
    if (!managed && (finalBytes <= initialBytes || elapsed <= 0.0)) {
        throw std::runtime_error("No video sent during WHIP measurement");
    }
    if (finalBytes >= initialBytes && elapsed > 0.0) {
        std::cout << "whip-sent-bytes\t" << finalBytes - initialBytes << '\n'
                  << "whip-sent-kbps\t" << (finalBytes - initialBytes) * 8.0 / elapsed / 1000.0 << '\n';
    }
    if (managed && finalBytes >= initialBytes && elapsed > 0.0) {
        // Output frames are read only after stop. This total includes the
        // initial encoder startup; the other counters start at first bytes.
        std::cout << "managed\tmetrics\t" << static_cast<uint64_t>(elapsed * 1000)
                  << '\t' << obs_output_get_total_frames(output.get())
                  << '\t' << attempted << '\t' << lagged
                  << '\t' << finalBytes - initialBytes << '\n';
    }
    std::cout << "whip-stop\tok\n" << std::flush;
}

using VideoEncoder = std::unique_ptr<obs_encoder_t, decltype(&obs_encoder_release)>;

NvencTuning configuredNvencTuning()
{
    const char* value = std::getenv("VIBEKORD_NVENC_TUNING");
    return parseNvencTuning(value ? value : "");
}

VideoEncoder createHardwareEncoder(const HardwareEncoder& candidate, uint32_t bitrate,
    NvencTuning tuning = configuredNvencTuning())
{
    const char* codec = obs_get_encoder_codec(candidate.id);
    if (!codec || !(obs_get_encoder_caps(candidate.id) & OBS_ENCODER_CAP_PASS_TEXTURE)) {
        throw std::runtime_error("Hardware encoder is not registered");
    }
    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
    if (!settings) throw std::runtime_error("Cannot allocate encoder settings");
    const bool h264 = std::string_view(codec) == "h264";
    obs_data_set_string(settings.get(), "rate_control", "CBR");
    obs_data_set_int(settings.get(), "bitrate", bitrate);
    obs_data_set_int(settings.get(), "keyint_sec", 2);
    // WHIP's H.264 offer uses constrained baseline. Disable B-frames and
    // request repeated parameter sets where the OBS encoder supports them.
    switch (candidate.backend) {
    case EncoderBackend::Nvenc:
        obs_data_set_int(settings.get(), "bf", 0);
        obs_data_set_bool(settings.get(), "lookahead", false);
        obs_data_set_bool(settings.get(), "repeat_headers", h264);
        obs_data_set_string(settings.get(), "preset", "p3");
        obs_data_set_string(settings.get(), "tune", nvencTuningSettings(tuning).tune);
        obs_data_set_string(settings.get(), "multipass", nvencTuningSettings(tuning).multipass);
        obs_data_set_string(settings.get(), "profile", h264 ? "baseline" : "main");
        break;
    case EncoderBackend::Qsv:
        // OBS 32's QSV implementation casts bitrate to mfxU16. Do not wrap.
        if (bitrate > 65535) throw std::runtime_error("QSV bitrate exceeds 65535 kbit/s");
        obs_data_set_int(settings.get(), "max_bitrate", bitrate);
        obs_data_set_int(settings.get(), "bframes", 0);
        obs_data_set_string(settings.get(), "latency", "low");
        obs_data_set_string(settings.get(), "target_usage", "TU6");
        obs_data_set_bool(settings.get(), "repeat_headers", h264);
        obs_data_set_string(settings.get(), "profile", h264 ? "baseline" : "main");
        break;
    case EncoderBackend::Amf:
        obs_data_set_int(settings.get(), "bf", 0);
        obs_data_set_bool(settings.get(), "repeat_headers", h264);
        obs_data_set_string(settings.get(), "profile", h264 ? "constrained_baseline" : "main");
        obs_data_set_string(settings.get(), "preset", "speed");
        break;
    case EncoderBackend::Vaapi:
        obs_data_set_int(settings.get(), "bf", 0);
        // FFmpeg AV_PROFILE_H264_CONSTRAINED_BASELINE = 66 | (1 << 9),
        // AV_PROFILE_AV1_MAIN = 0. VAAPI's profile property is an integer.
        obs_data_set_int(settings.get(), "profile", h264 ? (66 | (1 << 9)) : 0);
        break;
    }
    VideoEncoder encoder(obs_video_encoder_create(candidate.id, "Vibekord hardware encoder", settings.get(), nullptr), obs_encoder_release);
    if (!encoder) throw std::runtime_error("Cannot create hardware encoder");
    obs_encoder_set_video(encoder.get(), obs_get_video());
    return encoder;
}

// Exercise the real encoder with the selected source and requested settings,
// before using the single-use WHIP token. No payload leaves this process.
int probeHardwareEncoder(const HardwareEncoder& candidate, uint32_t bitrate, bool managed = true, bool previewTest = false,
    NvencTuning tuning = configuredNvencTuning(), const std::shared_ptr<EncoderLatency>& latency = {})
{
    auto encoder = createHardwareEncoder(candidate, bitrate, tuning);
    nextLatencySink = latency;
    std::unique_ptr<obs_output_t, decltype(&releaseOutput)> output(
        obs_output_create("vibekord_packet_smoke", "Vibekord encoder probe", nullptr, nullptr), releaseOutput);
    nextLatencySink.reset();
    if (!output) throw std::runtime_error("Cannot create local encoder probe");
    obs_output_set_video_encoder(output.get(), encoder.get());
    if (!obs_output_start(output.get())) throw std::runtime_error("Hardware encoder initialization failed");
    const auto started = Clock::now();
    const auto deadline = started + 4s;
    while (Clock::now() < deadline && obs_output_get_total_bytes(output.get()) == 0) {
        checkStop(managed);
        if (!obs_output_active(output.get()) || !obs_encoder_active(encoder.get()))
            throw std::runtime_error("Hardware encoder stopped during probe");
        pumpPortal();
    }
    if (!obs_output_get_total_bytes(output.get())) throw std::runtime_error("Hardware encoder produced no packets");
    if (previewTest) {
        auto packets = std::make_shared<PreviewPackets>();
        auto preview = startPreviewOutput(encoder.get(), packets);
        if (!preview) throw std::runtime_error("Cannot attach local preview to the active encoder");
        const auto previewDeadline = Clock::now() + 3s;
        while (Clock::now() < previewDeadline) {
            pumpPortal();
            packets->write(std::cout);
        }
    }
    if (!managed && !previewTest) {
        const auto sampleDeadline = Clock::now() + 2s;
        while (Clock::now() < sampleDeadline && obs_output_active(output.get())) {
            checkStop(false);
            pumpPortal();
        }
        if (!obs_output_active(output.get())) throw std::runtime_error("Hardware encoder stopped during measurement");
    }
    const auto elapsed = std::chrono::duration<double>(Clock::now() - started).count();
    obs_output_force_stop(output.get());
    const auto stopped = Clock::now() + 5s;
    while (obs_output_active(output.get()) && Clock::now() < stopped) {
        checkStop(managed);
        pumpPortal();
    }
    if (obs_output_active(output.get())) throw std::runtime_error("Hardware probe did not stop");
    if (managed || previewTest) return 0;
    return static_cast<int>(obs_output_get_total_frames(output.get()) / elapsed + 0.5);
}

void runLocalCapture(obs_encoder_t* encoder, obs_source_t* source)
{
    auto packets = std::make_shared<PreviewPackets>();
    auto output = startPreviewOutput(encoder, packets);
    if (!output) throw std::runtime_error("Cannot start the local OBS output");

    const auto deadline = Clock::now() + 15s;
    while (!obs_output_get_total_bytes(output.get()) && Clock::now() < deadline) {
        checkStop(true);
        if (!obs_output_active(output.get())) break;
        pumpPortal();
    }
    if (!obs_output_get_total_bytes(output.get()))
        throw std::runtime_error("Local OBS output produced no packets");

    std::cout << "managed\tstreaming\n" << std::flush;
    bool sourceLost = false;
    bool portalClosed = false;
    while (!stopRequested(true)) {
        if (!obs_output_active(output.get()) || !obs_encoder_active(encoder))
            throw std::runtime_error("Local OBS output became inactive");
        bool active = obs_source_active(source) && obs_source_get_width(source) && obs_source_get_height(source);
        bool closed = false;
#ifndef _WIN32
        closed = activePortalSelection && activePortalSelection->closed();
        if (closed) {
            if (!portalClosed) obs_set_output_source(0, nullptr);
            active = false;
        }
#endif
        const bool newlyClosed = closed && !portalClosed;
        portalClosed = closed;
        if (sourceLost == active || newlyClosed) {
            sourceLost = !active;
            if (sourceLost) {
                const char* reason = "window";
#ifdef _WIN32
                if (windowsCaptureWaitingForLeagueClient()) reason = "league";
#else
                if (activePortalSelection && activePortalSelection->closed()) reason = "portal-closed";
#endif
                std::cout << "managed\tsource-lost\t" << reason << '\n' << std::flush;
            } else std::cout << "managed\tsource-recovered\n" << std::flush;
        }
        packets->write(std::cout);
        if (!std::cout) throw std::runtime_error("Local OBS output pipe closed");
        pumpPortal();
    }
}

void runManagedEncoder(std::string_view codec, obs_source_t* source, const char* token,
                       uint32_t bitrate, bool audio, const char* endpoint, std::string_view backend,
                       const std::function<void()>& retireInitialSource)
{
    registerPacketSink();
    for (const auto& candidate : hardwareEncoders(codec)) {
        checkStop(true);
        if (!candidate.id || !matchesBackend(candidate.backend, backend)) continue;
        const char* registered = obs_get_encoder_codec(candidate.id);
        if (!registered || codec != registered || !(obs_get_encoder_caps(candidate.id) & OBS_ENCODER_CAP_PASS_TEXTURE)) continue;
        VideoEncoder encoder(nullptr, obs_encoder_release);
        try {
            // Only dynamic WHIP encoders start conservatively. Fixed-bitrate
            // hardware and local benchmarks retain the configured rate.
            const bool dynamic = token && (obs_get_encoder_caps(candidate.id) & OBS_ENCODER_CAP_DYN_BITRATE);
            const uint32_t startingBitrate = dynamic
                ? std::min(bitrate, std::max(500u, std::min(6000u, (bitrate * 65u + 50u) / 100u)))
                : bitrate;
            encoder = createHardwareEncoder(candidate, startingBitrate);
            // Initialize the actual encoder once without starting a dummy
            // stream. OBS 33 reuses an initialized encoder when the real
            // output starts (including video/audio pairing and first IDR).
            // Starting a local sink first would make WHIP wait for the next
            // keyframe, adding up to a GOP of latency.
            std::unique_ptr<obs_output_t, decltype(&releaseOutput)> probe(
                obs_output_create("vibekord_packet_smoke", "Vibekord encoder initialization", nullptr, nullptr), releaseOutput);
            if (!probe) throw std::runtime_error("Cannot allocate encoder initialization output");
            obs_output_set_video_encoder(probe.get(), encoder.get());
            if (!obs_output_initialize_encoders(probe.get(), 0))
                throw std::runtime_error("Hardware encoder initialization failed");
        } catch (const std::exception&) {
            encoder.reset();
            obs_wait_for_destroy_queue();
            std::cout << "encoder-probe-failed\t" << candidate.id << '\n' << std::flush;
            continue;
        }
        std::cout << "managed\tencoder\t" << backendName(candidate.backend) << '\n' << std::flush;
        // Once negotiation begins, never retry a consumed WHIP token.
        if (token) runWhipSmoke(encoder.get(), source, token, true, bitrate, audio, endpoint, retireInitialSource);
        else runLocalCapture(encoder.get(), source);
        return;
    }
    checkStop(true);
    std::cout << "managed\tno-hardware-encoder\n" << std::flush;
    throw std::runtime_error("No working hardware encoder for the requested codec/profile");
}

void runEncodedSmoke(const char* encoderId, obs_source_t* source, const char* whipToken, bool managed, uint32_t bitrate, bool audio, const char* endpoint,
    const std::function<void()>& retireInitialSource)
{
    const char* codec = obs_get_encoder_codec(encoderId);
    auto encoder = createHardwareEncoder({encoderId, EncoderBackend::Nvenc}, bitrate);

    if (whipToken) {
        runWhipSmoke(encoder.get(), source, whipToken, managed, bitrate, audio, endpoint, retireInitialSource);
        return;
    }

    registerPacketSink();
    std::unique_ptr<obs_output_t, decltype(&releaseOutput)> output(
        obs_output_create("vibekord_packet_smoke", "Vibekord packet smoke", nullptr, nullptr), releaseOutput);
    if (!output) throw std::runtime_error("Cannot create local packet sink");
    obs_output_set_video_encoder(output.get(), encoder.get());
    std::cout << "encoder-requested\t" << encoderId << '\n'
              << "codec\t" << codec << '\n'
              << "target-kbps\t" << bitrate << '\n' << std::flush;
    if (!obs_output_start(output.get())) {
        const char* error = obs_encoder_get_last_error(encoder.get());
        throw std::runtime_error(std::string("Cannot start NVENC: ") + (error ? error : "see libobs log"));
    }
    const auto started = Clock::now();
    while (Clock::now() - started < 10s) {
        checkStop();
        pumpPortal();
        if (!obs_output_active(output.get()) || !obs_encoder_active(encoder.get())) {
            throw std::runtime_error("Encoder or packet sink stopped unexpectedly");
        }
        if (!obs_source_active(source) || !obs_source_get_width(source) || !obs_source_get_height(source)) {
            throw std::runtime_error("Capture source became inactive or lost its dimensions");
        }
    }
    // Stop delivery before reading OBS's non-atomic output frame counter.
    const auto elapsed = std::chrono::duration<double>(Clock::now() - started).count();
    obs_output_force_stop(output.get());
    const auto deadline = Clock::now() + 10s;
    while (obs_output_active(output.get()) && Clock::now() < deadline) pumpPortal();
    if (obs_output_active(output.get())) throw std::runtime_error("Packet sink stop timed out");
    const int frames = obs_output_get_total_frames(output.get());
    const auto bytes = obs_output_get_total_bytes(output.get());
    std::cout << "encoded-frames\t" << frames << '\n'
              << "encoded-fps\t" << frames / elapsed << '\n'
              << "encoded-bytes\t" << bytes << '\n'
              << "encoded-kbps\t" << bytes * 8.0 / elapsed / 1000.0 << '\n' << std::flush;
    if (frames <= 0 || bytes == 0) throw std::runtime_error("No encoded video delivered");
    checkStop();
}

// Wait for deferred source destruction before the outer session unloads modules.
struct DestroyQueue {
    ~DestroyQueue() { obs_wait_for_destroy_queue(); }
};

void runCapture(const char* encoderId, const char* whipToken, bool managed, uint32_t bitrate, bool audio, const char* endpoint, std::string_view backend, std::string_view target)
{
    StopSignals signals;
    DestroyQueue destroyQueue;
    checkStop(managed);
    obs_video_info video{};
    if (!obs_get_video_info(&video) || video.output_format != VIDEO_FORMAT_NV12 ||
        video.colorspace != VIDEO_CS_709 || video.range != VIDEO_RANGE_PARTIAL) {
        throw std::runtime_error("Capture requires initialized NV12 BT.709 limited-range SDR video");
    }
    const char* type = captureType();
#ifdef _WIN32
    if (!target.empty()) {
        registerWindowsCaptureSource();
        type = windowsCaptureSourceId;
    }
#else
    (void)target;
#endif
    std::cout << "capture-source\t" << type << '\n'
              << "capture-output-color\tNV12\tBT709\tlimited\n"
              << "capture-reference-nits\t" << obs_get_video_sdr_white_level()
              << '\t' << obs_get_video_hdr_nominal_peak_level() << '\n';
    std::cout << (target.empty() ? "portal\tselect a monitor or window within 60 seconds\n"
                                 : "managed\tstarting-selected-source\n") << std::flush;

    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
    if (!settings) throw std::runtime_error("Cannot allocate capture settings");
#ifdef _WIN32
    if (!target.empty()) {
        obs_data_set_string(settings.get(), "target", std::string(target).c_str());
    } else {
        const auto monitor = pickWindowsMonitor([managed]() { return stopRequested(managed); });
        if (monitor.empty()) {
            if (managed) throw ManagedCancelled{};
            throw std::runtime_error("Windows display selection cancelled");
        }
        obs_data_set_string(settings.get(), "monitor_id", monitor.c_str());
        obs_data_set_bool(settings.get(), "capture_cursor", true);
        // Keep HDR precision when the selected Windows source supports it.
        // OBS's DXGI/WGC render path maps HDR to our SDR canvas. Forcing SDR
        // at acquisition can lose highlights before that conversion happens.
        // SDR sources stay SDR; do not attach a second tone-mapping filter.
        obs_data_set_bool(settings.get(), "force_sdr", false);
    }
#else
    obs_data_set_bool(settings.get(), "ShowCursor", true);
    // Never import a saved restore token. The portal must ask for permission.
    auto portalSelection = std::make_unique<PortalSelection>();
#endif
    std::unique_ptr<obs_source_t, decltype(&obs_source_release)> source(
        obs_source_create(type, "Vibekord capture smoke", settings.get(), nullptr), obs_source_release);
    if (!source) throw std::runtime_error("Cannot create capture source");
    std::unique_ptr<obs_scene_t, decltype(&removeScene)> scene(
        obs_scene_create("Vibekord smoke scene"), removeScene);
    if (!scene) throw std::runtime_error("Cannot create scene");
    // obs_scene_add returns a scene-owned item. Remove it (not release it)
    // after clearing the output, so its reference to the capture source is
    // dropped before scene/source destruction, including on exceptions.
    std::unique_ptr<obs_sceneitem_t, decltype(&obs_sceneitem_remove)> item(
        obs_scene_add(scene.get(), source.get()), obs_sceneitem_remove);
    if (!item) throw std::runtime_error("Cannot add capture source to scene");
    vec2 bounds{};
    vec2_set(&bounds, static_cast<float>(video.base_width), static_cast<float>(video.base_height));
    obs_sceneitem_set_bounds_type(item.get(), OBS_BOUNDS_SCALE_INNER);
    obs_sceneitem_set_bounds_alignment(item.get(), OBS_ALIGN_CENTER);
    obs_sceneitem_set_alignment(item.get(), OBS_ALIGN_TOP | OBS_ALIGN_LEFT);
    obs_sceneitem_set_bounds(item.get(), &bounds);
    SceneOutput output(scene.get());

    const auto selectionDeadline = Clock::now() + 60s;
    uint32_t width = 0, height = 0;
    while (Clock::now() < selectionDeadline) {
        checkStop(managed);
        pumpPortal();
#ifndef _WIN32
        const auto selectionResult = portalSelection->result();
        if (selectionResult == PortalSelection::Result::Cancelled) {
            if (managed) {
                std::cout << "managed\tportal-picker-cancelled\n" << std::flush;
                throw ManagedCancelled{};
            }
            throw std::runtime_error("Portal capture selection cancelled");
        }
        if (selectionResult == PortalSelection::Result::Failed)
            throw std::runtime_error("Portal capture selection failed");
#endif
        width = obs_source_get_width(source.get());
        height = obs_source_get_height(source.get());
        if (width && height && obs_source_active(source.get())) break;
    }
    if (!width || !height || !obs_source_active(source.get())) {
        throw std::runtime_error("No active capture source (portal cancelled, denied or timed out)");
    }
#ifndef _WIN32
    activePortalSelection = portalSelection.get();
    if (managedPortalAudio && managed) portalAudioApproved = approvePortalAudio(*portalSelection);
    if (portalSelection->closed()) throw ManagedCancelled{};
#endif
    std::cout << "source-size\t" << width << 'x' << height << '\n'
              << "output-size\t" << video.output_width << 'x' << video.output_height << '\n'
              << (managed ? "capture\tselected source\n" :
                   (whipToken ? "capture\tmove something in the selected source for 30 seconds\n" :
                                "capture\tmove something in the selected source for 10 seconds\n"))
              << std::flush;

    const auto retireInitialSource = [&]() {
        item.reset();
        scene.reset();
        source.reset();
    };
    if (managed && encoderId) {
        runManagedEncoder(encoderId, source.get(), whipToken, bitrate, audio, endpoint, backend, retireInitialSource);
        return;
    }
    if (encoderId) {
        runEncodedSmoke(encoderId, source.get(), whipToken, managed, bitrate, audio, endpoint, retireInitialSource);
        return;
    }

    FrameStats stats;
    stats.width = video.output_width;
    stats.height = video.output_height;
    const auto started = Clock::now();
    {
        RawSubscription subscription(stats);
        while (Clock::now() - started < 10s) {
            checkStop(managed);
            pumpPortal();
            if (!obs_source_active(source.get()) || !obs_source_get_width(source.get()) ||
                !obs_source_get_height(source.get())) {
                throw std::runtime_error("Capture source became inactive or lost its dimensions");
            }
        }
    }
    const auto elapsed = std::chrono::duration<double>(Clock::now() - started).count();
    std::cout << "composed-frames\t" << stats.frames.load() << '\n'
              << "composed-fps\t" << stats.frames.load() / elapsed << '\n'
              << "sample-changes\t" << stats.changes.load() << '\n'
              << "visible-frames\t" << stats.visibleFrames.load() << '\n'
              << "luma-samples\t" << stats.lumaSamples.load() << '\n'
              << "luma-below-black\t" << stats.belowBlack.load() << '\n'
              << "luma-at-black\t" << stats.atBlack.load() << '\n'
              << "luma-at-white\t" << stats.atWhite.load() << '\n'
              << "luma-above-white\t" << stats.aboveWhite.load() << '\n' << std::flush;
    if (stats.frames.load() == 0 || stats.changes.load() == 0 || stats.visibleFrames.load() == 0) {
        throw std::runtime_error("No changing visible output detected; select a moving, non-black source");
    }
    checkStop(managed);
}

struct BenchmarkPattern {
    uint32_t width = 0;
    uint32_t height = 0;
    float position = 0;
};

void registerBenchmarkPattern()
{
    obs_source_info info{};
    info.id = "vibekord_encoder_pattern";
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW;
    info.get_name = [](void*) { return "Vibekord encoder benchmark pattern"; };
    info.create = [](obs_data_t*, obs_source_t*) -> void* {
        obs_video_info video{};
        if (!obs_get_video_info(&video)) return nullptr;
        return new (std::nothrow) BenchmarkPattern{video.base_width, video.base_height};
    };
    info.destroy = [](void* data) { delete static_cast<BenchmarkPattern*>(data); };
    info.get_width = [](void* data) { return static_cast<BenchmarkPattern*>(data)->width; };
    info.get_height = [](void* data) { return static_cast<BenchmarkPattern*>(data)->height; };
    info.video_tick = [](void* data, float seconds) {
        auto& pattern = *static_cast<BenchmarkPattern*>(data);
        pattern.position += seconds * 250.0f;
        if (pattern.position >= 512.0f) pattern.position -= 512.0f;
    };
    info.video_render = [](void* data, gs_effect_t*) {
        const auto& pattern = *static_cast<BenchmarkPattern*>(data);
        auto* effect = obs_get_base_effect(OBS_EFFECT_SOLID);
        auto* color = gs_effect_get_param_by_name(effect, "color");
        auto* technique = gs_effect_get_technique(effect, "Solid");
        const auto draw = [&](float x, float y, uint32_t width, uint32_t height, float tint) {
            vec4 value;
            vec4_set(&value, tint, 0.26f + tint * 0.35f, 0.74f - tint * 0.4f, 1.0f);
            gs_effect_set_vec4(color, &value);
            gs_matrix_push();
            gs_matrix_translate3f(x, y, 0);
            gs_technique_begin(technique);
            gs_technique_begin_pass(technique, 0);
            gs_draw_sprite(nullptr, 0, width, height);
            gs_technique_end_pass(technique);
            gs_technique_end(technique);
            gs_matrix_pop();
        };
        draw(0, 0, pattern.width, pattern.height, 0.09f);
        const auto stripe = pattern.width / 16;
        for (uint32_t i = 0; i < 16; ++i) {
            const auto offset = static_cast<uint32_t>(pattern.position * (1.0f + i / 12.0f));
            const auto y = (offset + i * 73) % pattern.height;
            draw(static_cast<float>(i * stripe), static_cast<float>(y), stripe,
                 pattern.height / 3, 0.18f + (i % 5) * 0.13f);
        }
    };
    obs_register_source(&info);
}

} // namespace

void runHardwareProbe(std::string_view codec, uint32_t bitrate, bool previewTest)
{
    StopSignals signals;
    DestroyQueue destroyQueue;
    std::unique_ptr<obs_scene_t, decltype(&removeScene)> scene(
        obs_scene_create("Vibekord hardware probe"), removeScene);
    if (!scene) throw std::runtime_error("Cannot create hardware probe scene");
    registerBenchmarkPattern();
    std::unique_ptr<obs_source_t, decltype(&obs_source_release)> pattern(
        obs_source_create_private("vibekord_encoder_pattern", "Benchmark pattern", nullptr), obs_source_release);
    if (!pattern || !obs_scene_add(scene.get(), pattern.get()))
        throw std::runtime_error("Cannot create benchmark motion pattern");
    SceneOutput output(scene.get());
    registerPacketSink();
    for (const auto backend : hardwareBackends) {
        const char* status = "unavailable";
        for (const auto& candidate : hardwareEncoders(codec)) {
            checkStop();
            if (!candidate.id || candidate.backend != backend) continue;
            const char* registered = obs_get_encoder_codec(candidate.id);
            if (!registered || codec != registered ||
                !(obs_get_encoder_caps(candidate.id) & OBS_ENCODER_CAP_PASS_TEXTURE)) continue;
            status = "failed";
            try {
                const auto fps = probeHardwareEncoder(candidate, bitrate, false, previewTest);
                if (fps > 0) {
                    std::cout << "encoder-fps\t" << codec << '\t' << backendName(backend)
                              << '\t' << fps << '\n';
                }
                status = "usable";
            } catch (const std::exception&) {
                checkStop();
            }
            obs_wait_for_destroy_queue();
            if (std::string_view(status) == "usable") break;
        }
        std::cout << "hardware-probe\t" << codec << '\t' << backendName(backend)
                  << '\t' << status << '\n' << std::flush;
    }
    checkStop();
}

void runNvencComparison(std::string_view codec, uint32_t bitrate)
{
    StopSignals signals;
    DestroyQueue destroyQueue;
    std::unique_ptr<obs_scene_t, decltype(&removeScene)> scene(
        obs_scene_create("Vibekord NVENC comparison"), removeScene);
    if (!scene) throw std::runtime_error("Cannot create NVENC comparison scene");
    registerBenchmarkPattern();
    std::unique_ptr<obs_source_t, decltype(&obs_source_release)> pattern(
        obs_source_create_private("vibekord_encoder_pattern", "Benchmark pattern", nullptr), obs_source_release);
    if (!pattern || !obs_scene_add(scene.get(), pattern.get()))
        throw std::runtime_error("Cannot create benchmark motion pattern");
    SceneOutput output(scene.get());
    registerPacketSink();
    const auto candidate = hardwareEncoders(codec)[0];
    // Alternate, so background load and clock ramps affect both alike.
    for (int round = 1; round <= 3; ++round) {
        for (const auto tuning : {NvencTuning::Quality, NvencTuning::LowLatency}) {
            const auto lagged = obs_get_lagged_frames();
            const auto skipped = video_output_get_skipped_frames(obs_get_video());
            auto latency = std::make_shared<EncoderLatency>();
            const auto fps = probeHardwareEncoder(candidate, bitrate, false, false, tuning, latency);
            const auto packets = latency->packets.load();
            if (!packets) throw std::runtime_error("NVENC comparison received no packets");
            std::cout << "nvenc-compare\t" << round << '\t' << nvencTuningSettings(tuning).name
                      << "\tfps\t" << fps
                      << "\tmean-ms\t" << static_cast<double>(latency->totalUs.load()) / packets / 1000
                      << "\tmax-ms\t" << static_cast<double>(latency->maxUs.load()) / 1000
                      << "\tlagged\t" << obs_get_lagged_frames() - lagged
                      << "\tskipped\t" << video_output_get_skipped_frames(obs_get_video()) - skipped
                      << '\n' << std::flush;
            obs_wait_for_destroy_queue();
        }
    }
    checkStop();
}

void runCaptureSmoke(const char* encoderId, const char* whipToken, bool managed, uint32_t bitrate, bool audio, const char* endpoint, std::string_view backend, std::string_view target)
{
    try {
        runCapture(encoderId, whipToken, managed, bitrate, audio, endpoint, backend, target);
    } catch (const ManagedCancelled&) {
        // All local OBS objects and the deferred destroy queue have unwound.
        std::cout << "managed\tcancelled\n" << std::flush;
    }
}
