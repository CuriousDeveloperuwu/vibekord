// SPDX-License-Identifier: GPL-2.0-or-later
#include "preview-packets.h"
#include <chrono>
#include <future>
#include <sstream>

int main()
{
    PreviewPackets packets;
    std::ostringstream output;
    const uint8_t sample[] = {0, 1, 2, 255};
    packets.push(sample, sizeof sample, 9, false);
    packets.write(output);
    if (!output.str().empty()) return 1;

    packets.push(sample, sizeof sample, 10, true);
    packets.push(sample, sizeof sample, 11, false);
    packets.write(output);
    if (output.str() != "managed\tpreview\t10\tk\tAAEC/w==\nmanaged\tpreview\t11\td\tAAEC/w==\n") return 2;

    output.str("");
    for (int i = 0; i < 13; ++i) packets.push(sample, sizeof sample, 20 + i, false);
    packets.write(output);
    if (!output.str().empty()) return 3;
    packets.push(sample, sizeof sample, 40, true);
    packets.write(output);
    if (output.str() != "managed\tpreview\t40\tk\tAAEC/w==\n") return 4;

    // the producer can keep dropping stale preview packets while the pipe blocks.
    std::promise<void> enteredSignal, resumeSignal;
    auto entered = enteredSignal.get_future();
    auto resume = resumeSignal.get_future();
    packets.push(sample, sizeof sample, 41, true);
    std::thread writer([&] {
        packets.drain([&](const std::string&) {
            enteredSignal.set_value();
            resume.wait();
            return false;
        });
    });
    const auto writerReady = entered.wait_for(std::chrono::seconds(1));
    auto producer = std::async(std::launch::async, [&] {
        for (int i = 0; i < 13; ++i) packets.push(sample, sizeof sample, 42 + i, false);
        packets.push(sample, sizeof sample, 55, true);
    });
    const auto producerReady = producer.wait_for(std::chrono::seconds(1));
    resumeSignal.set_value();
    writer.join();
    producer.get();
    if (writerReady != std::future_status::ready || producerReady != std::future_status::ready) return 5;
    output.str("");
    packets.write(output);
    return output.str() == "managed\tpreview\t55\tk\tAAEC/w==\n" ? 0 : 6;
}
