// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <cstdint>
#include <deque>
#include <mutex>
#include <ostream>
#include <vector>

class PreviewPackets {
public:
    void push(const uint8_t* data, size_t size, int64_t timestamp, bool key)
    {
        if (!data || !size) return;
        std::lock_guard lock(mutex_);
        if (size > maxPacketBytes || queuedBytes_ + size > maxQueueBytes ||
            packets_.size() == maxPackets) {
            packets_.clear();
            queuedBytes_ = 0;
            needsKey_ = true;
        }
        if (size > maxPacketBytes || (needsKey_ && !key)) return;
        needsKey_ = false;
        packets_.push_back({{data, data + size}, timestamp, key});
        queuedBytes_ += size;
    }

    void write(std::ostream& out)
    {
        std::deque<Packet> ready;
        {
            std::lock_guard lock(mutex_);
            ready.swap(packets_);
            queuedBytes_ = 0;
        }
        for (const auto& packet : ready) {
            out << "managed\tpreview\t" << packet.timestamp << '\t'
                << (packet.key ? "k" : "d") << '\t';
            writeBase64(out, packet.bytes);
            out << '\n';
        }
        if (!ready.empty()) out.flush();
    }

private:
    struct Packet {
        std::vector<uint8_t> bytes;
        int64_t timestamp;
        bool key;
    };

    static void writeBase64(std::ostream& out, const std::vector<uint8_t>& bytes)
    {
        static constexpr auto alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        std::vector<char> encoded((bytes.size() + 2) / 3 * 4);
        for (size_t i = 0, j = 0; i < bytes.size(); i += 3, j += 4) {
            const unsigned first = bytes[i];
            const unsigned second = i + 1 < bytes.size() ? bytes[i + 1] : 0;
            const unsigned third = i + 2 < bytes.size() ? bytes[i + 2] : 0;
            encoded[j] = alphabet[first >> 2];
            encoded[j + 1] = alphabet[((first & 3) << 4) | (second >> 4)];
            encoded[j + 2] = i + 1 < bytes.size() ? alphabet[((second & 15) << 2) | (third >> 6)] : '=';
            encoded[j + 3] = i + 2 < bytes.size() ? alphabet[third & 63] : '=';
        }
        out.write(encoded.data(), static_cast<std::streamsize>(encoded.size()));
    }

    static constexpr size_t maxPacketBytes = 2 * 1024 * 1024;
    static constexpr size_t maxQueueBytes = 4 * 1024 * 1024;
    static constexpr size_t maxPackets = 12;
    std::mutex mutex_;
    std::deque<Packet> packets_;
    size_t queuedBytes_ = 0;
    bool needsKey_ = true;
};
