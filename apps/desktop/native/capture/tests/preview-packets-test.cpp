// SPDX-License-Identifier: GPL-2.0-or-later
#include "preview-packets.h"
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
    return output.str() == "managed\tpreview\t40\tk\tAAEC/w==\n" ? 0 : 4;
}
