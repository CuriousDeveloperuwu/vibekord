#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSource;
uniform ivec4 uCrop;
uniform ivec2 uOutput;
uniform bool uFlip;
uniform float uSharpness;
out vec4 fragColor;

vec2 outputPosition() {
    return vec2(gl_FragCoord.x, uFlip ? float(uOutput.y) - gl_FragCoord.y : gl_FragCoord.y);
}

vec2 sourcePosition() {
    return outputPosition() * vec2(uCrop.zw) / vec2(uOutput) - 0.5;
}

// clamp all taps to the crop, not to the underlying video, including at the
// crop boundary. video uploads and intermediate textures share top-first rows.
vec3 readPixel(ivec2 p) {
    return texelFetch(uSource, uCrop.xy + clamp(p, ivec2(0), uCrop.zw - 1), 0).rgb;
}

vec3 readLinear(vec2 p) {
    vec2 uv = vec2(uCrop.xy) + clamp(p, vec2(0), vec2(uCrop.zw - 1)) + 0.5;
    return texture(uSource, uv / vec2(textureSize(uSource, 0))).rgb;
}
