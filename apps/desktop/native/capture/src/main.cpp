// SPDX-License-Identifier: GPL-2.0-or-later
#ifdef _WIN32
#include <winsock2.h>
#endif
#include <obs.h>
#include <obs-encoder.h>
#ifndef _WIN32
#include <obs-nix-platform.h>
#endif
#include <util/base.h>

#include "capture-smoke.h"
#include "preview-packets.h"
#include "capture-profile.h"
#include "hardware-encoders.h"
#include "managed-input.h"
#include "warm-start-command.h"

#ifdef _WIN32
#include <windows.h>
#include <random>
#else
#include <X11/Xlib.h>
#include <wayland-client.h>
#endif

#include <array>
#include <charconv>
#include <cstdarg>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>

namespace fs = std::filesystem;

namespace {

// libobs takes UTF-8 bytes through const char*, while C++20 and later
// return std::u8string from filesystem::path::u8string().
std::string pathUtf8(const fs::path& path)
{
    const auto bytes = path.u8string();
    return std::string(reinterpret_cast<const char*>(bytes.data()), bytes.size());
}

// Keep logs separate from the probe's inventory on stdout.
void obsLog(int level, const char* format, va_list args, void*)
{
    {
        std::lock_guard lock(previewLogMutex);
        if (previewLogQueue) {
            char message[1024];
            std::vsnprintf(message, sizeof(message), format, args);
            for (auto* ch = message; *ch; ++ch) {
                if (*ch == '\n' || *ch == '\r') *ch = ' ';
            }
            previewLogQueue->log("[libobs:" + std::to_string(level) + "] " + message + "\n");
            return;
        }
    }
    std::fprintf(stderr, "[libobs:%d] ", level);
    std::vfprintf(stderr, format, args);
    std::fputc('\n', stderr);
}

#ifndef _WIN32
bool hasEnv(const char* name)
{
    const char* value = std::getenv(name);
    return value && *value;
}

class DisplayConnection {
public:
    DisplayConnection()
    {
        const char* session = std::getenv("XDG_SESSION_TYPE");
        const bool wayland = (session && std::string_view(session) == "wayland") ||
            ((!session || std::string_view(session) != "x11") &&
             (hasEnv("WAYLAND_DISPLAY") || hasEnv("WAYLAND_SOCKET")));
        if (wayland) {
            wayland_ = wl_display_connect(nullptr);
            if (!wayland_) {
                throw std::runtime_error("Cannot connect to the Wayland display");
            }
            obs_set_nix_platform(OBS_NIX_PLATFORM_WAYLAND);
            obs_set_nix_platform_display(wayland_);
            kind_ = "wayland";
        } else {
            if (!XInitThreads()) {
                throw std::runtime_error("XInitThreads failed");
            }
            x11_ = XOpenDisplay(nullptr);
            if (!x11_) {
                throw std::runtime_error("Cannot connect to the X11 display");
            }
            obs_set_nix_platform(OBS_NIX_PLATFORM_X11_EGL);
            obs_set_nix_platform_display(x11_);
            kind_ = "x11";
        }
    }

    ~DisplayConnection()
    {
        obs_set_nix_platform_display(nullptr);
        if (wayland_) wl_display_disconnect(wayland_);
        if (x11_) XCloseDisplay(x11_);
    }

    DisplayConnection(const DisplayConnection&) = delete;
    DisplayConnection& operator=(const DisplayConnection&) = delete;
    const char* kind() const { return kind_; }

private:
    wl_display* wayland_ = nullptr;
    Display* x11_ = nullptr;
    const char* kind_ = nullptr;
};

#else
class DisplayConnection {
public:
    const char* kind() const { return "windows"; }
};
#endif

// Do not read or modify the user's OBS Studio configuration.
class ProbeConfig {
public:
    ProbeConfig()
    {
#ifdef _WIN32
        std::random_device random;
        for (unsigned attempt = 0; attempt < 16; ++attempt) {
            auto candidate = fs::temp_directory_path() / ("vibekord-capture-" + std::to_string(random()) + "-" + std::to_string(random()));
            if (fs::create_directory(candidate)) {
                directory_ = std::move(candidate);
                path_ = pathUtf8(directory_);
                return;
            }
        }
        throw std::runtime_error("Cannot create a temporary OBS configuration directory");
#else
        std::string pattern = (fs::temp_directory_path() / "vibekord-capture-XXXXXX").string();
        if (!mkdtemp(pattern.data())) {
            throw std::runtime_error("Cannot create a temporary OBS configuration directory");
        }
        directory_ = fs::path(pattern);
        path_ = pathUtf8(directory_);
#endif
    }
    ~ProbeConfig()
    {
        std::error_code error;
        fs::remove_all(directory_, error);
        if (error) std::cerr << "Could not remove temporary configuration: " << error.message() << '\n';
    }
    ProbeConfig(const ProbeConfig&) = delete;
    ProbeConfig& operator=(const ProbeConfig&) = delete;
    const char* path() const { return path_.c_str(); }
private:
    fs::path directory_;
    std::string path_;
};

class ObsSession {
public:
    explicit ObsSession(const char* configPath)
    {
        if (!obs_startup("en-US", configPath, nullptr)) {
            throw std::runtime_error("obs_startup failed");
        }
    }
    ~ObsSession() { obs_shutdown(); }
    ObsSession(const ObsSession&) = delete;
    ObsSession& operator=(const ObsSession&) = delete;
};

struct ModulePaths {
    fs::path libraries;
    fs::path data;
};

fs::path bundledRuntime()
{
#ifdef _WIN32
    std::wstring name(32768, L'\0');
    const DWORD length = GetModuleFileNameW(nullptr, name.data(), static_cast<DWORD>(name.size()));
    if (!length || length >= name.size()) throw std::runtime_error("Cannot locate capture executable");
    name.resize(length);
    const fs::path executable(name);
#else
    const auto executable = fs::read_symlink("/proc/self/exe");
#endif
    const auto root = executable.parent_path().parent_path();
    if (fs::is_regular_file(root / "runtime-layout-v1")) return root;
    return {};
}

#ifdef _WIN32
bool checkWindowsRuntime()
{
    const auto runtime = bundledRuntime();
    if (runtime.empty() || obs_get_version() != LIBOBS_API_VER ||
        !fs::is_regular_file(runtime / "share/obs/libobs/default.effect")) {
        return false;
    }
    ProbeConfig config;
    ObsSession obs(config.path());
    for (const auto* relative : {L"bin/libcurl.dll", L"bin/datachannel.dll", L"bin/libobs-d3d11.dll", L"bin/libobs-winrt.dll",
                                 L"modules/win-capture.dll", L"modules/obs-webrtc.dll", L"modules/win-wasapi.dll"}) {
        const auto library = runtime / relative;
        const auto module = LoadLibraryExW(library.c_str(), nullptr,
            LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
        if (!module) {
            std::cerr << "Could not load " << pathUtf8(library.filename())
                      << " (Windows error " << GetLastError() << ")\n";
            return false;
        }
        FreeLibrary(module);
    }
    return true;
}
#endif

ModulePaths modulePaths(const fs::path& runtime)
{
    if (!runtime.empty()) {
        return {runtime / "modules", runtime / "share/obs/obs-plugins"};
    }
    if (std::string_view(VIBEKORD_OBS_MODULE_DIR).size()) {
        return {VIBEKORD_OBS_MODULE_DIR, VIBEKORD_OBS_MODULE_DATA_DIR};
    }
#ifdef _WIN32
    throw std::runtime_error("Windows requires an explicitly staged OBS runtime or both module directory overrides");
#else
    // OBS 33 reorganized the core modules. Support the legacy layout too.
    const std::array<ModulePaths, 2> layouts{{
        {"/usr/lib/obs-modules/core", "/usr/share/obs/obs-modules/core"},
        {"/usr/lib/obs-plugins", "/usr/share/obs/obs-plugins"}
    }};
    for (const auto& layout : layouts) {
        if (fs::is_directory(layout.libraries) && fs::is_directory(layout.data)) {
            return layout;
        }
    }
    throw std::runtime_error("OBS module directories not found; configure both VIBEKORD_OBS_MODULE_DIR and VIBEKORD_OBS_MODULE_DATA_DIR");
#endif
}

bool loadModule(const ModulePaths& paths, const char* id)
{
#ifdef _WIN32
    const auto library = paths.libraries / (std::string(id) + ".dll");
#else
    const auto library = paths.libraries / (std::string(id) + ".so");
#endif
    const auto data = paths.data / id;
    if (!fs::is_regular_file(library)) {
        std::cout << "module\t" << id << "\tmissing\n";
        return false;
    }
    obs_module_t* module = nullptr;
    const auto libraryPath = pathUtf8(library);
    const auto dataPath = pathUtf8(data);
    const int result = obs_open_module(&module, libraryPath.c_str(), dataPath.c_str());
    if (result != MODULE_SUCCESS || !module) {
        std::cout << "module\t" << id << "\topen-failed\t" << result << '\n';
        return false;
    }
    if (!obs_init_module(module)) {
        std::cout << "module\t" << id << "\tinit-failed\n";
        return false;
    }
    std::cout << "module\t" << id << "\tloaded\n";
    return true;
}

void initMedia(const CaptureProfile& profile, const fs::path& runtime)
{
    obs_video_info video{};
#ifdef _WIN32
    const std::string graphics = runtime.empty() ? VIBEKORD_OBS_GRAPHICS :
        pathUtf8(runtime / "bin/libobs-d3d11.dll");
#else
    const std::string graphics = runtime.empty() ? VIBEKORD_OBS_GRAPHICS :
        pathUtf8(runtime / "lib/libobs-opengl.so");
#endif
    video.graphics_module = graphics.c_str();
    video.fps_num = profile.fps;
    video.fps_den = 1;
    video.base_width = profile.width;
    video.base_height = profile.height;
    video.output_width = profile.width;
    video.output_height = profile.height;
    // The encoder and WHIP output remain SDR even if the source is HDR.
    video.output_format = VIDEO_FORMAT_NV12;
    video.adapter = 0;
    video.gpu_conversion = true;
    video.colorspace = VIDEO_CS_709;
    video.range = VIDEO_RANGE_PARTIAL;
    video.scale_type = OBS_SCALE_BILINEAR;
    const int result = obs_reset_video(&video);
    if (result != OBS_VIDEO_SUCCESS) {
        throw std::runtime_error("obs_reset_video failed: " + std::to_string(result));
    }

    // Match OBS's standard reference levels explicitly; these are nominal
    // values, not measurements of the selected display. Set them before
    // creating any capture source so the GPU conversion uses one policy.
    obs_set_video_levels(300.0f, 1000.0f);

    obs_audio_info audio{};
    audio.samples_per_sec = 48000;
    audio.speakers = SPEAKERS_STEREO;
    if (!obs_reset_audio(&audio)) {
        throw std::runtime_error("obs_reset_audio failed");
    }
}

using EnumTypes = bool (*)(size_t, const char**);
size_t printTypes(const char* kind, EnumTypes enumerate)
{
    size_t index = 0;
    const char* id = nullptr;
    for (; enumerate(index, &id); ++index) {
        if (id) std::cout << kind << '\t' << id << '\n';
    }
    return index;
}

bool hasCaptureType(bool wayland)
{
    const char* id = nullptr;
    for (size_t index = 0; obs_enum_input_types(index, &id); ++index) {
        if (!id) continue;
        const std::string_view type(id);
#ifdef _WIN32
        (void)wayland;
        if (type == "monitor_capture") return true;
#else
        if (type == "pipewire-screen-capture-source" ||
            type == "pipewire-desktop-capture-source" ||
            type == "pipewire-window-capture-source") {
            return true;
        }
        if (!wayland && (type == "xshm_input" || type == "xshm_input_v2" ||
                         type == "xcomposite_input")) {
            return true;
        }
#endif
    }
    return false;
}

std::string loopbackEndpoint(unsigned port)
{
    return "http://127.0.0.1:" + std::to_string(port) + "/whip/native";
}

void configureCapture(std::string_view audioMode, std::string_view& target)
{
#ifdef _WIN32
    managedApplicationAudio = audioMode == "wasapi-app";
    managedSilentAudio = audioMode == "wasapi-silent";
    if (audioMode != "off" && audioMode != "wasapi" && !managedApplicationAudio && !managedSilentAudio)
        throw std::runtime_error("Unsupported audio mode");
    if (target.substr(0, 5) == "game:") {
        managedGameCapture = true;
        target.remove_prefix(5);
    }
    if (target.substr(0, 14) == "follow:window:") {
        managedWindowFollow = true;
        target.remove_prefix(7);
    }
    if ((managedGameCapture || managedApplicationAudio) && target.substr(0, 7) != "window:")
        throw std::runtime_error("Game capture and application audio require an approved window");
#else
    managedPortalAudio = audioMode == "venmic-auto";
    if (audioMode != "off" && audioMode != "venmic" && !managedPortalAudio)
        throw std::runtime_error("Unsupported audio mode");
    if (!target.empty()) throw std::runtime_error("Explicit capture selection is only supported on Windows");
#endif
}

void run(std::string_view command, const char* whipToken,
         const CaptureProfile& profile, std::string_view codec, bool audio,
         const char* endpoint, std::string_view backend, std::string_view target)
{
    const bool warmCapture = command == "--warm-managed";
    const bool managedCapture = warmCapture || command == "--whip-managed" || command == "--local-capture";
    std::optional<warm_start::Start> warmRequest;
    std::string warmEndpoint;
    auto bitrate = profile.bitrate;
#ifdef _WIN32
    // Windows SDK and deployed libobs must come from the same OBS build.
    if (obs_get_version() != LIBOBS_API_VER) throw std::runtime_error("Windows OBS SDK/runtime version mismatch");
#endif
    const auto runtime = bundledRuntime();
    const auto paths = modulePaths(runtime);
    ProbeConfig config;
    DisplayConnection display;
    // Destruction order matters: libobs shuts down before the display/config.
    {
        ObsSession obs(config.path());
        if (!runtime.empty()) {
            // Supply core shader/effect data when the host has no OBS installed.
            const auto coreDataPath = pathUtf8(runtime / "share/obs/libobs/");
            obs_add_data_path(coreDataPath.c_str());
        }
        if (managedCapture && !warmCapture) {
            std::cout << "managed\tinitializing-graphics\n" << std::flush;
        }
        try {
            initMedia(profile, runtime);
        } catch (const std::exception&) {
            if (managedCapture && !warmCapture)
                std::cout << "managed\tfailure\tgraphics-initialization-failed\t0\n" << std::flush;
            throw;
        }
        if (managedCapture && !warmCapture) {
            std::cout << "managed\tloading-capture-modules\n" << std::flush;
        }
        std::cout << "libobs\t" << obs_get_version_string() << '\n';
        std::cout << "platform\t" << display.kind() << '\n';
        std::cout << "media\tinitialized\n";

        // Fixed allowlist: never scan/load arbitrary user-installed plugins.
#ifdef _WIN32
        const bool captureModule = loadModule(paths, "win-capture");

#else
        const bool captureModule = loadModule(paths, "linux-pipewire");
#endif
        if (command == "--hardware-probe" || command == "--preview-probe") {
            for (const char* id : {"obs-nvenc", "obs-qsv11", "obs-ffmpeg"}) {
                loadModule(paths, id);
            }
            obs_post_load_modules();
            runHardwareProbe(codec, profile.bitrate, command == "--preview-probe");
        } else if (command == "--compare-nvenc") {
            if (!loadModule(paths, "obs-nvenc")) throw std::runtime_error("NVENC module unavailable");
            obs_post_load_modules();
            runNvencComparison(codec, profile.bitrate);
        } else if (command != "--probe") {
            if (!captureModule) throw std::runtime_error("Native capture module unavailable");
            const char* encoder = nullptr;
            bool ffmpeg = false;
            if (managedCapture) {
                // Registration is an availability hint, not proof that a device
                // can encode the requested profile. The capture code probes it.
                loadModule(paths, "obs-nvenc");
                loadModule(paths, "obs-qsv11");
                ffmpeg = loadModule(paths, "obs-ffmpeg");
                encoder = codec.data(); // validated H.264 / AV1 request
            } else if (command == "--encode-smoke" || command == "--encode-smoke-av1" || whipToken) {
                if (!loadModule(paths, "obs-nvenc")) throw std::runtime_error("NVENC module unavailable");
                encoder = nvencEncoder(command == "--encode-smoke-av1" ? "av1" : codec);
            }
            const bool whipModule = (warmCapture || whipToken) && loadModule(paths, "obs-webrtc");
            if (whipToken && !whipModule) throw std::runtime_error("OBS WHIP module unavailable");
#ifdef _WIN32
            constexpr auto audioModule = "win-wasapi";
#else
            constexpr auto audioModule = "linux-pulseaudio";
#endif
            const bool audioLoaded = (warmCapture || audio) && ffmpeg && loadModule(paths, audioModule);
            if (audio && !audioLoaded) throw std::runtime_error("Native audio modules unavailable");
            obs_post_load_modules();
            if (warmCapture) {
                // Loaded modules and a blank canvas are ready. No source,
                // audio route, encoder, token or network output exists yet.
                std::cout << "warm\tready\n" << std::flush;
                std::string line;
                for (;;) {
                    const int c = std::cin.get();
                    if (c == EOF) return; // supervisor closed the idle lease
                    if (c == '\n') break;
                    if (line.size() >= warm_start::maxCommandBytes)
                        throw std::runtime_error("Warm start command too large");
                    line.push_back(static_cast<char>(c));
                }
                warmRequest = warm_start::parse(line);
                const auto& request = *warmRequest;
                target = request.target;
                configureCapture(request.audio, target);
                audio = request.audio != "off";
                if (audio && !audioLoaded) throw std::runtime_error("Native audio modules unavailable");
                if (!request.local && !whipModule) throw std::runtime_error("OBS WHIP module unavailable");
                command = request.local ? "--local-capture" : "--whip-managed";
                codec = request.codec;
                encoder = request.codec.c_str();
                backend = request.backend;
                bitrate = request.bitrate;
                whipToken = request.local ? nullptr : request.token.c_str();
                warmEndpoint = loopbackEndpoint(request.port);
                endpoint = warmEndpoint.c_str();
                std::cout << "managed\t1\nmanaged\twarm-start\n" << std::flush;
                if (managedInputStopped(managedStdin)) {
                    std::cout << "managed\tcancelled\n";
                    return;
                }
            }
            if (managedCapture) {
                bool registered = false;
                for (const auto& candidate : hardwareEncoders(codec)) {
                    if (!candidate.id || !matchesBackend(candidate.backend, backend)) continue;
                    const char* actual = obs_get_encoder_codec(candidate.id);
                    if (actual && codec == actual &&
                        (obs_get_encoder_caps(candidate.id) & OBS_ENCODER_CAP_PASS_TEXTURE)) {
                        registered = true;
                        break;
                    }
                }
                if (!registered) {
                    std::cout << "managed\tno-hardware-encoder\n" << std::flush;
                    throw std::runtime_error("No hardware encoder registered for the requested codec");
                }
            }
            runCaptureSmoke(encoder, whipToken, managedCapture, bitrate, audio, endpoint, backend, target);
        } else {
#ifndef _WIN32
            const bool x11 = loadModule(paths, "linux-capture");
#endif
            for (const char* id : {"obs-x264", "obs-ffmpeg", "obs-nvenc", "obs-qsv11", "obs-webrtc"}) {
                loadModule(paths, id);
            }
            obs_post_load_modules();

            printTypes("input", obs_enum_input_types);
            const auto encoders = printTypes("encoder", obs_enum_encoder_types);
            printTypes("output", obs_enum_output_types);
            const bool wayland = std::string_view(display.kind()) == "wayland";
#ifdef _WIN32
            const bool capture = captureModule;
#else
            const bool capture = wayland ? captureModule : (x11 || captureModule);
#endif
            if (!capture || !hasCaptureType(wayland) || encoders == 0) {
                throw std::runtime_error("No compatible screen capture type or encoder type registered");
            }
        }
    }
    std::cout << "shutdown\tok\n";
    std::cout << command.substr(2) << "\tok\n";
}

} // namespace

int main(int argc, char** argv)
{
    const std::string_view command = argc >= 2 ? argv[1] : "";
#ifdef _WIN32
    if (!SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)) {
        return EXIT_FAILURE;
    }
    WSADATA sockets{};
    if (WSAStartup(MAKEWORD(2, 2), &sockets) != 0) {
        std::cerr << "Could not initialize Windows networking\n";
        return EXIT_FAILURE;
    }
    if (argc == 2 && command == "--runtime-check") {
        base_set_log_handler(obsLog, nullptr);
        try {
            if (!checkWindowsRuntime()) return EXIT_FAILURE;
            std::cout << "runtime-check\tok\n";
            return EXIT_SUCCESS;
        } catch (const std::exception& error) {
            std::cerr << error.what() << '\n';
            return EXIT_FAILURE;
        }
    }
#endif
    const bool hardwareProbe = command == "--hardware-probe" || command == "--preview-probe" ||
        command == "--compare-nvenc";
    const bool localCapture = command == "--local-capture";
    const bool warmCapture = command == "--warm-managed";
    const bool profiled = (command == "--whip-managed" && argc >= 4 && argc <= 9) ||
        (localCapture && argc >= 5 && argc <= 7) ||
        (hardwareProbe && argc == 5);
    if ((argc != 2 && !profiled && !(warmCapture && argc == 3)) ||
        (warmCapture && argc != 3) || ((hardwareProbe || localCapture) && !profiled) ||
        (command != "--probe" && command != "--capture-smoke" &&
         command != "--encode-smoke" && command != "--encode-smoke-av1" &&
         command != "--whip-smoke" && command != "--whip-managed" && !localCapture && !hardwareProbe && !warmCapture)) {
        const bool help = argc == 2 && std::string_view(argv[1]) == "--help";
        auto& stream = help ? std::cout : std::cerr;
        stream << "Usage: vibekord-capture --probe | --hardware-probe profile codec bitrate-kbps | --compare-nvenc profile codec bitrate-kbps | --capture-smoke | --encode-smoke | --encode-smoke-av1 | --whip-smoke | --whip-managed [profile codec [bitrate-kbps [off|venmic|venmic-auto|wasapi|wasapi-app|wasapi-silent [relay-port [auto|nvenc|qsv|vaapi|amf [windows-target]]]]]] | --local-capture profile codec bitrate-kbps [backend [windows-target]] | --warm-managed profile | --help\n";
        return help ? EXIT_SUCCESS : EXIT_FAILURE;
    }
    base_set_log_handler(obsLog, nullptr);
    try {
        auto profile = getCaptureProfile((profiled || warmCapture) ? argv[2] : "720p60");
        if (argc >= 5) profile.bitrate = parseCaptureBitrate(argv[4]);
        const std::string_view audioMode = !localCapture && argc >= 6 ? argv[5] : "off";
        std::string endpoint = "http://127.0.0.1:4991/whip/native";
        if (!localCapture && argc >= 7)
            endpoint = loopbackEndpoint(warm_start::relayPort(argv[6]));
        const std::string_view codec = profiled ? argv[3] : "h264";
        if (profiled) (void)hardwareEncoders(codec);
        std::string_view backend = "auto";
        if (localCapture && argc >= 6) backend = argv[5];
        if (!localCapture && argc >= 8) backend = argv[7];
        if (!validBackendSelection(backend)) throw std::runtime_error("Unsupported hardware encoder backend");
        std::string_view target;
        if (localCapture && argc == 7) target = argv[6];
        if (!localCapture && argc == 9) target = argv[8];
        if (!warmCapture) configureCapture(audioMode, target);
#ifdef _WIN32
        if (warmCapture || !target.empty()) SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
#endif
        std::string token;
        const bool managed = warmCapture || localCapture || command == "--whip-managed";
        if (managed) {
            if (!isManagedPipe(managedStdin)) {
                throw std::runtime_error("Managed capture requires a supervisor stdin pipe");
            }
            // The supervisor may die while OBS is logging. Do not let a
            // broken stdout/stderr pipe kill us before OBS cleans up.
#ifndef _WIN32
            if (std::signal(SIGPIPE, SIG_IGN) == SIG_ERR) {
                throw std::runtime_error("Cannot ignore SIGPIPE");
            }
#endif
        }
        if (command == "--whip-smoke" || command == "--whip-managed") {
            // Exactly one 64-digit bearer from stdin. Never accept it in argv,
            // the environment, settings files or diagnostic output.
            for (size_t i = 0; i < 64; ++i) {
                const int c = std::cin.get();
                if (c < 0 || !((c >= '0' && c <= '9') ||
                               (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) {
                    throw std::runtime_error("Expected a 64-digit hexadecimal WHIP token on stdin");
                }
                token.push_back(static_cast<char>(c));
            }
            if (std::cin.get() != '\n') throw std::runtime_error("Expected newline after WHIP token");
        }
        if (warmCapture) std::cout << "warm\tboot\n" << std::flush;
        if (managed && !warmCapture) {
            std::cout << "managed\t1\n" << std::flush;
            if (managedInputStopped(managedStdin)) {
                std::cout << "managed\tcancelled\n";
                return EXIT_SUCCESS;
            }
        }
        run(command, token.empty() ? nullptr : token.c_str(), profile, codec, audioMode != "off", endpoint.c_str(), backend, target);
        return EXIT_SUCCESS;
    } catch (const std::exception& error) {
        std::cerr << "[vibekord-capture] " << error.what() << '\n';
        return EXIT_FAILURE;
    }
}
