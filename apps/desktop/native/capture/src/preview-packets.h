// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <condition_variable>
#include <cstdio>
#include <cstdint>
#include <deque>
#include <mutex>
#include <ostream>
#include <sstream>
#include <thread>
#include <vector>

class PreviewPackets {
public:
    void push(const uint8_t* data, size_t size, int64_t timestamp, bool key)
    {
        if (!data || !size) return;
        std::lock_guard lock(mutex_);
        if (closed_) return;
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
        ready_.notify_one();
    }

    void write(std::ostream& out)
    {
        std::deque<Packet> ready;
        {
            std::lock_guard lock(mutex_);
            ready.swap(packets_);
            queuedBytes_ = 0;
        }
        for (const auto& packet : ready) writePacket(out, packet);
        if (!ready.empty()) out.flush();
    }

    void log(std::string line)
    {
        std::lock_guard lock(mutex_);
        if (closed_ || logs_.size() == 16) return;
        logs_.push_back(std::move(line));
        ready_.notify_one();
    }

    template<class Sink>
    void drain(Sink write)
    {
        for (;;) {
            Packet packet{};
            std::string payload;
            {
                std::unique_lock lock(mutex_);
                ready_.wait(lock, [&] { return closed_ || !packets_.empty() || !logs_.empty(); });
                if (closed_) return;
                if (!logs_.empty()) {
                    payload = std::move(logs_.front());
                    logs_.pop_front();
                } else {
                    packet = std::move(packets_.front());
                    packets_.pop_front();
                    queuedBytes_ -= packet.bytes.size();
                }
            }
            if (!packet.bytes.empty()) {
                std::ostringstream line;
                writePacket(line, packet);
                payload = line.str();
            }
            if (!write(payload)) return;
        }
    }

    // keep the managed WHIP control pipe independent of preview backpressure.
    void writeToDiagnosticPipe()
    {
        drain([](const std::string& payload) {
            return std::fwrite(payload.data(), 1, payload.size(), stderr) == payload.size() &&
                std::fflush(stderr) == 0;
        });
    }

    void close()
    {
        std::lock_guard lock(mutex_);
        closed_ = true;
        packets_.clear();
        logs_.clear();
        queuedBytes_ = 0;
        ready_.notify_one();
    }

private:
    struct Packet {
        std::vector<uint8_t> bytes;
        int64_t timestamp;
        bool key;
    };

    static void writePacket(std::ostream& out, const Packet& packet)
    {
        out << "managed\tpreview\t" << packet.timestamp << '\t'
            << (packet.key ? "k" : "d") << '\t';
        writeBase64(out, packet.bytes);
        out << '\n';
    }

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
    std::condition_variable ready_;
    bool closed_ = false;
    std::deque<Packet> packets_;
    std::deque<std::string> logs_;
    size_t queuedBytes_ = 0;
    bool needsKey_ = true;
};


inline std::mutex previewLogMutex;
inline PreviewPackets* previewLogQueue = nullptr;

// the supervisor drains stderr until process exit, including during stop.
class PreviewPipeWriter {
public:
    explicit PreviewPipeWriter(PreviewPackets& packets)
        : packets_(packets), thread_([&packets] { packets.writeToDiagnosticPipe(); })
    {
        std::lock_guard lock(previewLogMutex);
        previewLogQueue = &packets_;
    }
    ~PreviewPipeWriter()
    {
        packets_.close();
        thread_.join();
        std::lock_guard lock(previewLogMutex);
        previewLogQueue = nullptr;
    }

private:
    PreviewPackets& packets_;
    std::thread thread_;
};
