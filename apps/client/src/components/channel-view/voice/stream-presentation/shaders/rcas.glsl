//------------------------------------------------------------------------------------------------------------------------------
// FidelityFX Super Resolution Sample
//
// Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files(the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions :
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// FidelityFX FSR 1 RCAS with noise suppression, FP32 fragment-shader port.
// https://github.com/GPUOpen-Effects/FidelityFX-FSR
float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }

void main() {
    ivec2 p = ivec2(outputPosition());
    vec3 b = readPixel(p + ivec2(0, -1));
    vec3 d = readPixel(p + ivec2(-1, 0));
    vec3 e = readPixel(p);
    vec3 f = readPixel(p + ivec2(1, 0));
    vec3 h = readPixel(p + ivec2(0, 1));
    vec3 mn = min(min(b, d), min(f, h));
    vec3 mx = max(max(b, d), max(f, h));
    vec3 hitMin = min(mn, e) / max(4.0 * mx, vec3(1e-6));
    vec3 hitMax = (1.0 - max(mx, e)) / min(4.0 * mn - 4.0, vec3(-1e-6));
    vec3 lobes = max(-hitMin, hitMax);
    float lobe = clamp(max(max(lobes.r, lobes.g), lobes.b), -0.1875, 0.0);
    float high = max(max(luma(b), luma(d)), max(luma(f), luma(h)));
    float low = min(min(luma(b), luma(d)), min(luma(f), luma(h)));
    float noise = abs(0.25 * luma(b + d + f + h) - luma(e));
    noise = clamp(noise / max(max(high, luma(e)) - min(low, luma(e)), 1e-6), 0.0, 1.0);
    // linear gain maps the local 0 to 100 control to bypass to maximum RCAS.
    lobe *= uSharpness * (1.0 - 0.5 * noise);
    fragColor = vec4(clamp((e + lobe * (b + d + f + h)) / (1.0 + 4.0 * lobe), 0.0, 1.0), 1.0);
}
