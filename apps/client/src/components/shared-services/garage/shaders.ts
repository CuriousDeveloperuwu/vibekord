export const VERTEX_SHADER = `#version 300 es
in vec2 position;
out vec2 at;

void main() {
  at = vec2(position.x * .5 + .5, .5 - position.y * .5);
  gl_Position = vec4(position, 0., 1.);
}`;

// each room clip has a strip below the picture with one mask per screen, white where
// nobody sits in front of it
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;

const vec2 PICTURE = vec2(1600., 900.);
const vec2 CLIP = vec2(1600., 996.);
const vec2 MASK = vec2(112., 96.);

in vec2 at;
out vec4 color;

uniform sampler2D room;
uniform sampler2D nextRoom;
uniform sampler2D game;
uniform sampler2D waiting;
uniform sampler2D outline;
uniform float fade;
uniform int guests;
uniform int nextGuests;
uniform int screenGuests[3];
uniform mat3 screens[3];
uniform vec2 masks[3];

vec3 getScreen(int index, int count, vec2 point) {
  if (count == 0) return texture(waiting, point).rgb;

  float x = clamp(point.x, .004, .996);

  return texture(game, vec2((float(index) + x) / 3., point.y)).rgb;
}

vec3 getRoom(sampler2D clip, int count) {
  vec2 pixel = at * PICTURE;
  vec3 result = texture(clip, pixel / CLIP).rgb;

  for (int index = 0; index < 3; index++) {
    vec2 inMask = pixel - masks[index];
    bool isOutside = any(lessThan(inMask, vec2(1.))) ||
      any(greaterThan(inMask, MASK - 1.));

    if (count < screenGuests[index] || isOutside) continue;

    vec2 maskAt = vec2(float(index) * MASK.x, PICTURE.y) + inMask;
    float visible = smoothstep(.12, .9, texture(clip, maskAt / CLIP).r);
    vec3 point = screens[index] * vec3(pixel, 1.);
    vec3 screen = getScreen(index, count, clamp(point.xy / point.z, 0., 1.));

    // the reflections of the room stay on the glass
    result = mix(result, screen * .94 + result * .25, visible);
  }

  return result;
}

void main() {
  vec3 result = getRoom(room, guests);

  if (fade > 0.) result = mix(result, getRoom(nextRoom, nextGuests), fade);

  // solid inside of the outline, outside only the glow is added to the page
  float inside = texture(outline, at).r;

  color = vec4(mix(max(result - .03, 0.), result, inside), inside);
}`;
