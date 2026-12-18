#include "warm-start-command.h"
#include <cassert>
#include <string>

int main() {
    const std::string token(64, 'a');
    const auto request = warm_start::parse("start\twhip\th264\t8000\twasapi-app\t4567\tnvenc\twindow:1:123:456\t" + token);
    assert(!request.local && request.port == 4567 && request.bitrate == 8000);
    assert(request.codec == "h264" && request.audio == "wasapi-app");
    assert(request.backend == "nvenc" && request.target == "window:1:123:456" && request.token == token);
    const auto local = warm_start::parse("start\tlocal\tav1\t6000\toff\t0\tauto\t\t");
    assert(local.local && !local.port && local.token.empty());
    const auto rejects = [](const std::string& input) {
        try {
            (void)warm_start::parse(input);
            assert(false);
        } catch (const std::runtime_error&) {}
    };
    rejects("start\twhip\th264\t8000\toff\t0\tauto\t\t" + token);
    rejects("start\twhip\th264\t8000\toff\t65536\tauto\t\t" + token);
    rejects("start\twhip\th264\t8000\toff\thttps://example.invalid\tauto\t\t" + token);
    rejects("start\twhip\th264\t8000\toff\t1234\tauto\t\tbad-token");
    rejects("start\tlocal\th264\t8000\twasapi\t0\tauto\t\t");
    rejects("start\tlocal\th264\t8000\toff\t0\tauto\t\t" + token);
    rejects("start\tlocal\tav1\t499\toff\t0\tauto\t\t");
    rejects("start\tlocal\tav1\t8000\toff\t0\tbad\t\t");
    rejects("start\tlocal\th265\t8000\toff\t0\tauto\t\t");
    rejects("start\tlocal\tav1\t8000\toff\t0\tauto\t\t\n");
    rejects("start\tlocal\tav1\t8000\toff\t0\tauto\t" + std::string(8192, 'x') + "\t");
    rejects("start\tlocal\tav1\t8000\toff\t0\tauto\t\t\t");
}
