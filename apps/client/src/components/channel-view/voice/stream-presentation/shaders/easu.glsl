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
// FidelityFX FSR 1 EASU, FP32 fragment-shader port.
// https://github.com/GPUOpen-Effects/FidelityFX-FSR
float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }

void edge(inout vec2 dir, inout float len, float w,
          float a, float b, float c, float d, float e) {
    vec2 delta = vec2(d - b, e - a);
    vec2 span = max(abs(vec2(d - c, e - c)), abs(vec2(c - b, c - a)));
    vec2 strength = clamp(abs(delta) / max(span, vec2(1e-6)), 0.0, 1.0);
    dir += delta * w;
    len += dot(strength, strength) * w;
}

void tap(inout vec3 sum, inout float weight, vec2 off, vec2 dir,
         vec2 len, float lob, float clp, vec3 color) {
    vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
    float d2 = min(dot(v, v), clp);
    float wb = 0.4 * d2 - 1.0;
    float wa = lob * d2 - 1.0;
    float w = (25.0 / 16.0 * wb * wb - (25.0 / 16.0 - 1.0)) * wa * wa;
    sum += color * w;
    weight += w;
}

void main() {
    vec2 pos = sourcePosition();
    ivec2 p = ivec2(floor(pos));
    vec2 pp = fract(pos);
    vec3 b = readPixel(p + ivec2(0, -1));
    vec3 c = readPixel(p + ivec2(1, -1));
    vec3 e = readPixel(p + ivec2(-1, 0));
    vec3 f = readPixel(p);
    vec3 g = readPixel(p + ivec2(1, 0));
    vec3 h = readPixel(p + ivec2(2, 0));
    vec3 i = readPixel(p + ivec2(-1, 1));
    vec3 j = readPixel(p + ivec2(0, 1));
    vec3 k = readPixel(p + ivec2(1, 1));
    vec3 l = readPixel(p + ivec2(2, 1));
    vec3 n = readPixel(p + ivec2(0, 2));
    vec3 o = readPixel(p + ivec2(1, 2));
    vec2 dir = vec2(0);
    float len = 0.0;
    edge(dir, len, (1.0 - pp.x) * (1.0 - pp.y), luma(b), luma(e), luma(f), luma(g), luma(j));
    edge(dir, len, pp.x * (1.0 - pp.y), luma(c), luma(f), luma(g), luma(h), luma(k));
    edge(dir, len, (1.0 - pp.x) * pp.y, luma(f), luma(i), luma(j), luma(k), luma(n));
    edge(dir, len, pp.x * pp.y, luma(g), luma(j), luma(k), luma(l), luma(o));
    float dir2 = dot(dir, dir);
    dir = dir2 < 1.0 / 32768.0 ? vec2(1, 0) : dir * inversesqrt(dir2);
    len *= 0.5;
    len *= len;
    float stretch = dot(dir, dir) / max(abs(dir.x), abs(dir.y));
    vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
    float lob = 0.5 + (0.25 - 0.04 - 0.5) * len;
    float clp = 1.0 / lob;
    vec3 mn = min(min(f, g), min(j, k));
    vec3 mx = max(max(f, g), max(j, k));
    vec3 sum = vec3(0);
    float w = 0.0;
    tap(sum, w, vec2(0, -1) - pp, dir, len2, lob, clp, b);
    tap(sum, w, vec2(1, -1) - pp, dir, len2, lob, clp, c);
    tap(sum, w, vec2(-1, 1) - pp, dir, len2, lob, clp, i);
    tap(sum, w, vec2(0, 1) - pp, dir, len2, lob, clp, j);
    tap(sum, w, vec2(0, 0) - pp, dir, len2, lob, clp, f);
    tap(sum, w, vec2(-1, 0) - pp, dir, len2, lob, clp, e);
    tap(sum, w, vec2(1, 1) - pp, dir, len2, lob, clp, k);
    tap(sum, w, vec2(2, 1) - pp, dir, len2, lob, clp, l);
    tap(sum, w, vec2(2, 0) - pp, dir, len2, lob, clp, h);
    tap(sum, w, vec2(1, 0) - pp, dir, len2, lob, clp, g);
    tap(sum, w, vec2(1, 2) - pp, dir, len2, lob, clp, o);
    tap(sum, w, vec2(0, 2) - pp, dir, len2, lob, clp, n);
    fragColor = vec4(clamp(sum / max(w, 1e-6), mn, mx), 1.0);
}
