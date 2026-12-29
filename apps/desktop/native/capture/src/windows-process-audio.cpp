// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-process-audio.h"
#include "windows-capture-source.h"
#include "windows-league-watcher.h"

#include <windows.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <wrl.h>
#include <ks.h>
#include <ksmedia.h>
#include <util/platform.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

namespace {
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::Make;
using namespace std::chrono_literals;
using Process = league_follow::Process;

struct Event {
    HANDLE value = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    ~Event() { if (value) CloseHandle(value); }
    Event() = default;
    Event(const Event&) = delete;
    Event& operator=(const Event&) = delete;
};

bool sameProcess(const std::shared_ptr<Process>& a, const std::shared_ptr<Process>& b) {
    return a && b && a->pid == b->pid && a->started == b->started && a->alive() && b->alive();
}
bool authorized(const std::shared_ptr<Process>& process, bool exclude) {
    if (exclude) return process && process->alive();
    return sameProcess(process, windowsCaptureAudioProcess());
}

// The callback owns its completion event and activation parameters even if the
// waiting thread times out. FtmBase enables delivery from any COM apartment.
class Activation final : public Microsoft::WRL::RuntimeClass<
    Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>,
    Microsoft::WRL::FtmBase, IActivateAudioInterfaceCompletionHandler> {
public:
    Event event;
    AUDIOCLIENT_ACTIVATION_PARAMS params{};
    PROPVARIANT variant{};
    HRESULT status = E_FAIL;
    ComPtr<IAudioClient> client;

    void prepare(DWORD pid, bool exclude) {
        params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
        params.ProcessLoopbackParams.TargetProcessId = pid;
        params.ProcessLoopbackParams.ProcessLoopbackMode = exclude
            ? PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE
            : PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
        variant.vt = VT_BLOB;
        variant.blob.cbSize = sizeof(params);
        variant.blob.pBlobData = reinterpret_cast<BYTE*>(&params);
    }
    HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation* operation) override {
        HRESULT activation = E_FAIL;
        ComPtr<IUnknown> result;
        status = operation->GetActivateResult(&activation, result.GetAddressOf());
        if (SUCCEEDED(status)) status = activation;
        if (SUCCEEDED(status)) status = result.As(&client);
        SetEvent(event.value);
        return S_OK;
    }
};

// Resolve the API at runtime so an older Windows installation can still use
// regular WGC and system audio; never substitute a device-loopback client.
using ActivateFn = HRESULT (WINAPI*)(LPCWSTR, REFIID, PROPVARIANT*,
    IActivateAudioInterfaceCompletionHandler*, IActivateAudioInterfaceAsyncOperation**);
struct Library {
    HMODULE value = LoadLibraryExW(L"Mmdevapi.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    ~Library() { if (value) FreeLibrary(value); }
};

struct Session {
    Event receive;
    ComPtr<IAudioClient> client;
    ComPtr<IAudioCaptureClient> capture;
    std::vector<uint8_t> silence;
    std::chrono::steady_clock::time_point nextPeak = std::chrono::steady_clock::now() + 5s;
    float peak = 0.0f;
    bool started = false;
    const bool exclude;
    explicit Session(bool exclude) : exclude(exclude) {}
    ~Session() { if (started && client) client->Stop(); }
    bool open(ActivateFn activate, const std::shared_ptr<Process>& process,
              const std::atomic<bool>& stop) {
        if (!receive.value || !authorized(process, exclude) || !activate) return false;
        auto handler = Make<Activation>();
        if (!handler || !handler->event.value) return false;
        handler->prepare(process->pid, exclude);
        ComPtr<IActivateAudioInterfaceAsyncOperation> operation;
        if (FAILED(activate(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient),
                &handler->variant, handler.Get(), operation.GetAddressOf()))) return false;
        const auto deadline = std::chrono::steady_clock::now() + 4s;
        for (;;) {
            if (stop.load() || !authorized(process, exclude)) return false;
            const auto result = WaitForSingleObject(handler->event.value, 50);
            if (result == WAIT_OBJECT_0) break;
            if (result != WAIT_TIMEOUT || std::chrono::steady_clock::now() >= deadline) return false;
        }
        if (FAILED(handler->status) || !handler->client || !authorized(process, exclude)) return false;
        client = handler->client;
        WAVEFORMATEXTENSIBLE format{};
        format.Format.wFormatTag = WAVE_FORMAT_EXTENSIBLE;
        format.Format.nChannels = 2;
        format.Format.nSamplesPerSec = 48000;
        format.Format.wBitsPerSample = 32;
        format.Format.nBlockAlign = 8;
        format.Format.nAvgBytesPerSec = 48000 * 8;
        format.Format.cbSize = sizeof(WAVEFORMATEXTENSIBLE) - sizeof(WAVEFORMATEX);
        format.Samples.wValidBitsPerSample = 32;
        format.dwChannelMask = SPEAKER_FRONT_LEFT | SPEAKER_FRONT_RIGHT;
        // IEEE float subtype without a dependency on an external GUID symbol.
        constexpr GUID floatSubtype{0x00000003, 0x0000, 0x0010,
            {0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71}};
        format.SubFormat = floatSubtype;
        if (FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                10000000, 0, &format.Format, nullptr)) ||
            FAILED(client->SetEventHandle(receive.value)) ||
            FAILED(client->GetService(__uuidof(IAudioCaptureClient),
                reinterpret_cast<void**>(capture.GetAddressOf()))) ||
            !authorized(process, exclude) || FAILED(client->Start())) return false;
        started = true;
        return true;
    }
    void logPeak(const BYTE* bytes, UINT32 frames, DWORD flags) {
        if (!(flags & AUDCLNT_BUFFERFLAGS_SILENT)) {
            const auto* samples = reinterpret_cast<const float*>(bytes);
            for (size_t sample = 0; sample < static_cast<size_t>(frames) * 2; ++sample)
                peak = std::max(peak, std::abs(samples[sample]));
        }
        const auto now = std::chrono::steady_clock::now();
        if (now < nextPeak) return;
        const auto bounded = std::clamp(peak, 0.00001f, 1.0f);
        const auto dbfs = std::lround(20.0f * std::log10(bounded));
        std::cout << ("managed\tapp-audio-peak\t" + std::to_string(dbfs) + '\n') << std::flush;
        peak = 0.0f;
        nextPeak = now + 5s;
    }
    bool read(obs_source_t* source, const std::shared_ptr<Process>& process,
              const std::atomic<bool>& stop) {
        const auto signal = WaitForSingleObject(receive.value, 50);
        if (signal == WAIT_TIMEOUT) return true;
        if (signal != WAIT_OBJECT_0) return false;
        while (!stop.load() && authorized(process, exclude)) {
            UINT32 size = 0;
            if (FAILED(capture->GetNextPacketSize(&size))) return false;
            if (!size) return true;
            BYTE* bytes = nullptr;
            UINT32 frames = 0;
            DWORD flags = 0;
            UINT64 position = 0, timestamp = 0;
            if (FAILED(capture->GetBuffer(&bytes, &frames, &flags, &position, &timestamp)))
                return false;
            if (flags & AUDCLNT_BUFFERFLAGS_SILENT) {
                silence.assign(static_cast<size_t>(frames) * 8, 0);
                bytes = silence.data();
            }
            if (bytes && frames && !stop.load() && authorized(process, exclude)) {
                obs_source_audio packet{};
                packet.data[0] = bytes;
                packet.frames = frames;
                packet.speakers = SPEAKERS_STEREO;
                packet.samples_per_sec = 48000;
                packet.format = AUDIO_FORMAT_FLOAT;
                const auto now = os_gettime_ns();
                const auto duration = static_cast<uint64_t>(frames) * 1000000000ULL / 48000;
                packet.timestamp = now > duration ? now - duration : now;
                if (timestamp && !(flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR))
                    packet.timestamp = timestamp * 100;
                obs_source_output_audio(source, &packet);
                logPeak(bytes, frames, flags);
            }
            if (FAILED(capture->ReleaseBuffer(frames))) return false;
        }
        return true;
    }
};
} // namespace

WindowsProcessAudio::WindowsProcessAudio(obs_source_t* source, unsigned long excludedPid)
    : source(source), excludedPid(excludedPid), worker([this] { run(); }) {}
WindowsProcessAudio::~WindowsProcessAudio() {
    stop.store(true);
    if (worker.joinable()) worker.join();
}
void WindowsProcessAudio::run() {
    const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(com)) { initialFailure.store(true); return; }
    {
        Library library;
        auto activate = library.value ? reinterpret_cast<ActivateFn>(
            GetProcAddress(library.value, "ActivateAudioInterfaceAsync")) : nullptr;
        if (!activate) initialFailure.store(true);
        // Keep the process handle open throughout activation and delivery.
        // On League source changes/capture loss stop the old client before
        // opening the new one; no arbitrary process discovery or system mix.
        const bool exclude = excludedPid != 0;
        bool complete = true;
        const auto excluded = exclude ? league_follow::openIdentity(excludedPid, complete) : nullptr;
        if (exclude && !excluded) initialFailure.store(true);
        std::shared_ptr<Process> current;
        std::unique_ptr<Session> session;
        auto retry = std::chrono::steady_clock::time_point{};
        while (!stop.load() && !initialFailure.load()) {
            auto desired = exclude ? excluded : windowsCaptureAudioProcess();
            if (!sameProcess(current, desired)) {
                session.reset();
                current = desired && desired->alive() ? desired : nullptr;
                retry = {};
            }
            if (!current) {
                std::this_thread::sleep_for(50ms);
                continue;
            }
            if (!session && std::chrono::steady_clock::now() >= retry) {
                auto next = std::make_unique<Session>(exclude);
                if (next->open(activate, current, stop)) {
                    session = std::move(next);
                    initialized.store(true);
                    std::cout << "managed\tapp-audio-ready\n" << std::flush;
                } else if (authorized(current, exclude) && !stop.load()) {
                    if (!initialized.load()) initialFailure.store(true);
                    else std::cout << "managed\tapp-audio-unavailable\n" << std::flush;
                    retry = std::chrono::steady_clock::now() + 2s;
                }
            }
            if (session) {
                if (!session->read(source, current, stop)) {
                    session.reset();
                    retry = std::chrono::steady_clock::now() + 2s;
                    std::cout << "managed\tapp-audio-unavailable\n" << std::flush;
                }
            } else std::this_thread::sleep_for(50ms);
        }
    }
    CoUninitialize();
}
void registerWindowsProcessAudioSource() {
    obs_source_info info{};
    info.id = windowsProcessAudioSourceId;
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_AUDIO | OBS_SOURCE_DO_NOT_DUPLICATE;
    info.get_name = [](void*) { return "Vibekord process audio"; };
    info.create = [](obs_data_t*, obs_source_t*) -> void* { return new int(0); };
    info.destroy = [](void* data) { delete static_cast<int*>(data); };
    obs_register_source(&info);
}
