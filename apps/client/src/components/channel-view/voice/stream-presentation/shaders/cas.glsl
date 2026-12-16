// LICENSE
// =======
// Copyright (c) 2017-2019 Advanced Micro Devices, Inc. All rights reserved.
// -------
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
// files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
// modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
// Software is furnished to do so, subject to the following conditions:
// -------
// The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
// Software.
// -------
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
// ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
//------------------------------------------------------------------------------------------------------------------------------
// FidelityFX CAS 1.20190610 non-scaling RGB filter, FP32 port.
// https://github.com/GPUOpen-Effects/FidelityFX-CAS
// CAS operates in linear light. The canvas and uploaded SDR video use sRGB.
vec3 toLinear(vec3 rgb) {
    return mix(rgb / 12.92, pow((rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), rgb));
}
vec3 toSrgb(vec3 rgb) {
    return mix(rgb * 12.92, 1.055 * pow(rgb, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), rgb));
}
void main() {
    ivec2 p = ivec2(outputPosition());
    vec3 b = toLinear(readPixel(p + ivec2(0, -1)));
    vec3 d = toLinear(readPixel(p + ivec2(-1, 0)));
    vec3 e = toLinear(readPixel(p));
    vec3 f = toLinear(readPixel(p + ivec2(1, 0)));
    vec3 h = toLinear(readPixel(p + ivec2(0, 1)));
    vec3 mn = min(e, min(min(b, d), min(f, h)));
    vec3 mx = max(e, max(max(b, d), max(f, h)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-6)), 0.0, 1.0));
    // use the three-channel CAS path; 0 gives a true bypass.
    vec3 w = -amp * uSharpness / mix(8.0, 5.0, uSharpness);
    vec3 rgb = clamp((e + w * (b + d + f + h)) / (1.0 + 4.0 * w), 0.0, 1.0);
    fragColor = vec4(toSrgb(rgb), 1.0);
}
