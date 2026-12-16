// The MIT License(MIT)
//
// Copyright(c) 2022 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files(the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and / or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions :
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
// FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
// IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
// CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

// NVIDIA Image Scaling SDK v1.0.3, FP32 SDR fragment-shader port.
// https://github.com/NVIDIAGameWorks/NVIDIAImageScaling
// shared compute tiles are replaced by crop-clamped per-fragment taps.

uniform sampler2D uCoefficients;
const int kPhaseCount = 64;
const float kDetectRatio = 2.0 * 1127.0 / 1024.0;
const float kDetectThres = 64.0 / 1024.0;
const float kMinContrastRatio = 2.0;
const float kRatioNorm = 1.0 / 8.0;
const float kEps = 1.0 / 255.0;
const float kContrastBoost = 1.0;
const float kSharpStartY = 0.45;
const float kSharpScaleY = 1.0 / 0.45;
const float NIS_SCALE_FLOAT = 1.0;
float kSharpStrengthMin;
float kSharpStrengthScale;
float kSharpLimitMin;
float kSharpLimitScale;

float saturate(float x) { return clamp(x, 0.0, 1.0); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float coefficient(int phase, int tap, bool usm) {
    return texelFetch(uCoefficients, ivec2(tap, clamp(phase, 0, 63) + (usm ? 64 : 0)), 0).r;
}

vec4 GetEdgeMap(float p[36], int i, int j)
{
    float g_0 = abs(p[(0 + i) * 6 + (0 + j)] + p[(0 + i) * 6 + (1 + j)] + p[(0 + i) * 6 + (2 + j)] - p[(2 + i) * 6 + (0 + j)] - p[(2 + i) * 6 + (1 + j)] - p[(2 + i) * 6 + (2 + j)]);
    float g_45 = abs(p[(1 + i) * 6 + (0 + j)] + p[(0 + i) * 6 + (0 + j)] + p[(0 + i) * 6 + (1 + j)] - p[(2 + i) * 6 + (1 + j)] - p[(2 + i) * 6 + (2 + j)] - p[(1 + i) * 6 + (2 + j)]);
    float g_90 = abs(p[(0 + i) * 6 + (0 + j)] + p[(1 + i) * 6 + (0 + j)] + p[(2 + i) * 6 + (0 + j)] - p[(0 + i) * 6 + (2 + j)] - p[(1 + i) * 6 + (2 + j)] - p[(2 + i) * 6 + (2 + j)]);
    float g_135 = abs(p[(1 + i) * 6 + (0 + j)] + p[(2 + i) * 6 + (0 + j)] + p[(2 + i) * 6 + (1 + j)] - p[(0 + i) * 6 + (1 + j)] - p[(0 + i) * 6 + (2 + j)] - p[(1 + i) * 6 + (2 + j)]);

    float g_0_90_max = max(g_0, g_90);
    float g_0_90_min = min(g_0, g_90);
    float g_45_135_max = max(g_45, g_135);
    float g_45_135_min = min(g_45, g_135);

    float e_0_90 = 0.0;
    float e_45_135 = 0.0;

    if (g_0_90_max + g_45_135_max == 0.0)
    {
        return vec4(0, 0, 0, 0);
    }

    e_0_90 = min(g_0_90_max / (g_0_90_max + g_45_135_max), 1.0);
    e_45_135 = 1.0 - e_0_90;

    bool c_0_90 = (g_0_90_max > (g_0_90_min * kDetectRatio)) && (g_0_90_max > kDetectThres) && (g_0_90_max > g_45_135_min);
    bool c_45_135 = (g_45_135_max > (g_45_135_min * kDetectRatio)) && (g_45_135_max > kDetectThres) && (g_45_135_max > g_0_90_min);
    bool c_g_0_90 = g_0_90_max == g_0;
    bool c_g_45_135 = g_45_135_max == g_45;

    float f_e_0_90 = (c_0_90 && c_45_135) ? e_0_90 : 1.0;
    float f_e_45_135 = (c_0_90 && c_45_135) ? e_45_135 : 1.0;

    float weight_0 = (c_0_90 && c_g_0_90) ? f_e_0_90 : 0.0;
    float weight_90 = (c_0_90 && !c_g_0_90) ? f_e_0_90 : 0.0;
    float weight_45 = (c_45_135 && c_g_45_135) ? f_e_45_135 : 0.0;
    float weight_135 = (c_45_135 && !c_g_45_135) ? f_e_45_135 : 0.0;

    return vec4(weight_0, weight_90, weight_45, weight_135);
}


float CalcLTI(float p0, float p1, float p2, float p3, float p4, float p5, int phase_index)
{
    bool selector = (phase_index <= kPhaseCount / 2);
    float sel = selector ? p0 : p3;
    float a_min = min(min(p1, p2), sel);
    float a_max = max(max(p1, p2), sel);
    sel = selector ? p2 : p5;
    float b_min = min(min(p3, p4), sel);
    float b_max = max(max(p3, p4), sel);

    float a_cont = a_max - a_min;
    float b_cont = b_max - b_min;

    float cont_ratio = max(a_cont, b_cont) / (min(a_cont, b_cont) + kEps);
    return (1.0 - saturate((cont_ratio - kMinContrastRatio) * kRatioNorm)) * kContrastBoost;
}

float EvalPoly6(float pxl[6], int phase_int)
{
    float y = 0.;
    {
        for (int i = 0; i < 6; ++i)
        {
            y += coefficient(phase_int, i, false) * pxl[i];
        }
    }
    float y_usm = 0.;
    {
        for (int i = 0; i < 6; ++i)
        {
            y_usm += coefficient(phase_int, i, true) * pxl[i];
        }
    }

    // let's compute a piece-wise ramp based on luma
    float y_scale = 1.0 - saturate((y * (1.0 / NIS_SCALE_FLOAT) - kSharpStartY) * kSharpScaleY);

    // scale the ramp to sharpen as a function of luma
    float y_sharpness = y_scale * kSharpStrengthScale + kSharpStrengthMin;

    y_usm *= uSharpness == 0.0 ? 0.0 : y_sharpness;

    // scale the ramp to limit USM as a function of luma
    float y_sharpness_limit = (y_scale * kSharpLimitScale + kSharpLimitMin) * y;

    y_usm = min(y_sharpness_limit, max(-y_sharpness_limit, y_usm));
    // reduce ringing
    y_usm *= CalcLTI(pxl[0], pxl[1], pxl[2], pxl[3], pxl[4], pxl[5], phase_int);

    return y + y_usm;
}

float FilterNormal(float p[36], int phase_x_frac_int, int phase_y_frac_int)
{
    float h_acc = 0.0;
    for (int j = 0; j < 6; ++j)
    {
        float v_acc = 0.0;
        for (int i = 0; i < 6; ++i)
        {
            v_acc += p[(i) * 6 + (j)] * coefficient(phase_y_frac_int, i, false);
        }
        h_acc += v_acc * coefficient(phase_x_frac_int, j, false);
    }

    // let's return the sum unpacked -> we can accumulate it later
    return h_acc;
}

float AddDirFilters(float p[36], float phase_x_frac, float phase_y_frac, int phase_x_frac_int, int phase_y_frac_int, vec4 w)
{
    float f = 0.0;
    if (w.x > 0.0)
    {
        // 0 deg filter
        float interp0Deg[6];
        {
            for (int i = 0; i < 6; ++i)
                {
                    interp0Deg[i] = mix(p[(i) * 6 + (2)], p[(i) * 6 + (3)], phase_x_frac);
                }
        }
        f += EvalPoly6(interp0Deg, phase_y_frac_int) * w.x;
    }
    if (w.y > 0.0)
    {
        // 90 deg filter
        float interp90Deg[6];
        {
            for (int i = 0; i < 6; ++i)
                {
                    interp90Deg[i] = mix(p[(2) * 6 + (i)], p[(3) * 6 + (i)], phase_y_frac);
                }
        }

        f += EvalPoly6(interp90Deg, phase_x_frac_int) * w.y;
    }
    if (w.z > 0.0)
    {
        //45 deg filter
        float pphase_b45 = 0.5 + 0.5 * (phase_x_frac - phase_y_frac);

        float temp_interp45Deg[7];
        temp_interp45Deg[1] = mix(p[(2) * 6 + (1)], p[(1) * 6 + (2)], pphase_b45);
        temp_interp45Deg[3] = mix(p[(3) * 6 + (2)], p[(2) * 6 + (3)], pphase_b45);
        temp_interp45Deg[5] = mix(p[(4) * 6 + (3)], p[(3) * 6 + (4)], pphase_b45);
        {
            pphase_b45 = pphase_b45 - 0.5;
            float a = (pphase_b45 >= 0.) ? p[(0) * 6 + (2)] : p[(2) * 6 + (0)];
            float b = (pphase_b45 >= 0.) ? p[(1) * 6 + (3)] : p[(3) * 6 + (1)];
            float c = (pphase_b45 >= 0.) ? p[(2) * 6 + (4)] : p[(4) * 6 + (2)];
            float d = (pphase_b45 >= 0.) ? p[(3) * 6 + (5)] : p[(5) * 6 + (3)];
            temp_interp45Deg[0] = mix(p[(1) * 6 + (1)], a, abs(pphase_b45));
            temp_interp45Deg[2] = mix(p[(2) * 6 + (2)], b, abs(pphase_b45));
            temp_interp45Deg[4] = mix(p[(3) * 6 + (3)], c, abs(pphase_b45));
            temp_interp45Deg[6] = mix(p[(4) * 6 + (4)], d, abs(pphase_b45));
        }

        float interp45Deg[6];
        float pphase_p45 = phase_x_frac + phase_y_frac;
        if (pphase_p45 >= 1.0)
        {
            for (int i = 0; i < 6; i++)
                {
                    interp45Deg[i] = temp_interp45Deg[i + 1];
                }
            pphase_p45 = pphase_p45 - 1.0;
        }
        else
        {
            for (int i = 0; i < 6; i++)
                {
                    interp45Deg[i] = temp_interp45Deg[i];
                }
        }

        f += EvalPoly6(interp45Deg, int(pphase_p45 * 64.0)) * w.z;
    }
    if (w.w > 0.0)
    {
        //135 deg filter
        float pphase_b135 = 0.5 * (phase_x_frac + phase_y_frac);

        float temp_interp135Deg[7];
        temp_interp135Deg[1] = mix(p[(3) * 6 + (1)], p[(4) * 6 + (2)], pphase_b135);
        temp_interp135Deg[3] = mix(p[(2) * 6 + (2)], p[(3) * 6 + (3)], pphase_b135);
        temp_interp135Deg[5] = mix(p[(1) * 6 + (3)], p[(2) * 6 + (4)], pphase_b135);
        {
            pphase_b135 = pphase_b135 - 0.5;
            float a = (pphase_b135 >= 0.) ? p[(5) * 6 + (2)] : p[(3) * 6 + (0)];
            float b = (pphase_b135 >= 0.) ? p[(4) * 6 + (3)] : p[(2) * 6 + (1)];
            float c = (pphase_b135 >= 0.) ? p[(3) * 6 + (4)] : p[(1) * 6 + (2)];
            float d = (pphase_b135 >= 0.) ? p[(2) * 6 + (5)] : p[(0) * 6 + (3)];
            temp_interp135Deg[0] = mix(p[(4) * 6 + (1)], a, abs(pphase_b135));
            temp_interp135Deg[2] = mix(p[(3) * 6 + (2)], b, abs(pphase_b135));
            temp_interp135Deg[4] = mix(p[(2) * 6 + (3)], c, abs(pphase_b135));
            temp_interp135Deg[6] = mix(p[(1) * 6 + (4)], d, abs(pphase_b135));
        }

        float interp135Deg[6];
        float pphase_p135 = 1.0 + (phase_x_frac - phase_y_frac);
        if (pphase_p135 >= 1.0)
        {
            for (int i = 0; i < 6; ++i)
                {
                    interp135Deg[i] = temp_interp135Deg[i + 1];
                }
            pphase_p135 = pphase_p135 - 1.0;
        }
        else
        {
            for (int i = 0; i < 6; ++i)
                {
                    interp135Deg[i] = temp_interp135Deg[i];
                }
        }

        f += EvalPoly6(interp135Deg, int(pphase_p135 * 64.0)) * w.w;
    }
    return f;
}


void main() {
    float slider = uSharpness - 0.5;
    float maxScale = slider >= 0.0 ? 1.25 : 1.75;
    float minScale = slider >= 0.0 ? 1.25 : 1.0;
    kSharpStrengthMin = max(0.0, 0.4 + slider * minScale * 1.2);
    kSharpStrengthScale = 1.6 + slider * maxScale * 1.8 - kSharpStrengthMin;
    kSharpLimitMin = max(0.1, 0.14 + slider * minScale * 0.32);
    kSharpLimitScale = 0.5 + slider * minScale * 0.6 - kSharpLimitMin;

    vec2 pos = sourcePosition();
    ivec2 base = ivec2(floor(pos));
    vec2 frac = fract(pos);
    ivec2 phase = ivec2(frac * 64.0);
    float p[36];
    for (int i = 0; i < 6; ++i) {
        for (int j = 0; j < 6; ++j) {
            p[i * 6 + j] = lum(readPixel(base + ivec2(j - 2, i - 2)));
        }
    }
    vec4 w = mix(mix(GetEdgeMap(p, 1, 1), GetEdgeMap(p, 1, 2), frac.x),
                 mix(GetEdgeMap(p, 2, 1), GetEdgeMap(p, 2, 2), frac.x), frac.y);
    float y = FilterNormal(p, phase.x, phase.y) * (1.0 - dot(w, vec4(1.0)));
    y += AddDirFilters(p, frac.x, frac.y, phase.x, phase.y, w);
    vec3 rgb = readLinear(pos);
    fragColor = vec4(clamp(rgb + vec3(y - lum(rgb)), 0.0, 1.0), 1.0);
}
