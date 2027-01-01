// The sky. Field by field as SkyEngine.swift writes it. No star twinkles, and what is smaller than a pixel keeps its
// light instead of its size, so nothing flickers.
#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

struct SkyPoint {
  float4 place;
  float4 colour;
};
struct SkyFrame {
  float4x4 view;
  float4x4 lens;
  float4 screen;
  float4 way;
  float4 wave[4];
  float4 tint[4];
  float4 right, up, back;
  float4 gas;
  float4 core;
  float4 look;
  float4 moon;
  float4 sun;
  float4 corona;
  float4 size;
  float4 fall;
};
struct SkyBody {
  float4 box, light, middle, dark, sun, how, more;
};
struct SkyLayer {
  float4 light;
  float4 tint;
  float4 at;
  float4 size;
};
struct SkyStar {
  float4 place;
  float4 speed;
};

constant float skyLanding = 3.1;

// Where a star is on its own orbit at a time.
static float3 skyOrbit(float4 o, float4 p, float t) {
  bool flat = o.y < 1;
  float turn = p.x * t;
  float at = o.w + (flat ? 0.0 : turn), lies = o.z + (flat ? turn : 0.0);
  float2 q = float2(o.x * cos(at), o.x * o.y * sin(at));
  float c = cos(lies), s = sin(lies);
  return float3(q.x * c - q.y * s, p.y, q.x * s + q.y * c);
}
static float skyOne(float4 o) { return fract(sin(o.w * 91.7 + o.x * 37.3) * 4373.1); }

// MARK: stars

struct StarOut {
  float4 place [[position]];
  float size [[point_size]];
  float3 colour;
  float light;
};

vertex StarOut skyStarPlace(uint i [[vertex_id]], constant SkyFrame &f [[buffer(0)]],
                            constant SkyLayer &l [[buffer(1)]], const device float4 *orbit [[buffer(2)]],
                            const device float4 *about [[buffer(3)]], const device SkyStar *falls [[buffer(4)]]) {
  float4 o = orbit[i], a = about[i];
  float time = f.screen.z;
  float radius = o.x;
  float3 p;
  float born = 0;
  bool isFalling = l.size.z > 0.5;
  if (isFalling) {
    float h = skyOne(o);
    born = f.fall.w * pow(h, 9.0);
    float3 s = falls[i].place.xyz, v = falls[i].speed.xyz;
    if (f.fall.x < 1.5) {
      p = s;
    } else {
      // it comes down on its own place in the spiral, and keeps the speed it had
      float T = skyLanding * (0.6 + 0.4 * h), t = min(1.0, f.fall.y / T);
      float k = t * t * (3 - 2 * t), on = T * t * (1 - t) * (1 - t);
      float3 e = skyOrbit(o, a, f.fall.z);
      float way = atan2(e.z, e.x) - s.z;
      way -= 6.2831853 * (floor(way / 6.2831853 + 0.5) - floor(v.z * T * 0.06 + 0.5));
      float at = s.z + (way + a.x * (time - f.fall.z)) * k + v.z * on;
      float r = abs(mix(s.x, length(e.xz), k) + v.x * on);
      p = float3(r * cos(at), mix(s.y, e.y, k) + v.y * on, r * sin(at));
    }
  } else if (f.way.z < 1) {
    // the spiral winds itself out
    float open = saturate(f.way.z * 1.6 - radius * 0.5);
    open = 1 - pow(1 - open, 3.0);
    o.w -= (1 - open) * 5;
    o.x *= open;
    a.y *= open;
    p = skyOrbit(o, a, time);
  } else {
    p = skyOrbit(o, a, time);
  }
  float3 young = float3(0.397, 0.503, 1), disk = float3(1, 0.877, 0.716), old = float3(1, 0.558, 0.254);
  float3 colour = l.light.w > 0.5 ? l.tint.rgb : a.z < 0.5 ? mix(young, disk, a.z * 2) : mix(disk, old, a.z * 2 - 1);
  float gain = 0;
  for (int w = 0; w < 4; w++) {
    if (f.wave[w].w <= 0) continue;
    float d = (length(p.xz - f.wave[w].xy) - f.wave[w].z) / f.tint[w].w;
    float g = exp(-d * d) * f.wave[w].w;
    p.y += g * 0.028;
    gain += g;
    colour = mix(colour, f.tint[w].rgb, min(0.7, g * 0.6));
  }
  colour = mix(colour, float3(0.62, 0.78, 1), min(0.8, born));
  p = p * l.at.w + l.at.xyz;
  float4 v = f.view * float4(p, 1);
  StarOut out;
  out.place = f.lens * v;
  out.place.xy += f.screen.xy * out.place.w;
  float far = -v.z;
  float want = a.w * l.at.w * f.screen.w / max(0.02, far);
  float px = clamp(want, l.size.x, max(l.size.x, l.size.y * f.way.w)), e = want / px;
  out.size = px * (1 + f.way.x * 1.4);
  float light = l.light.x * min(1.0, e * e);
  if (l.light.y < 0.5) light *= 1 + gain * 3.4 + born * 5;
  if (isFalling) light *= smoothstep(0.35, 1.5, far);
  if (l.light.z > 0) light *= smoothstep(l.light.z * 0.3, l.light.z, far);
  light *= 1 - smoothstep(f.way.y - 0.18, f.way.y, radius);
  out.colour = colour;
  out.light = light;
  // what gives no light costs no pixels
  if (light < 0.0004 || far < 0.004) out.place = float4(0, 0, -2, 1);
  return out;
}

fragment half4 skyStarLook(StarOut in [[stage_in]], float2 at [[point_coord]],
                           constant SkyLayer &l [[buffer(1)]]) {
  float2 d = at * 2 - 1;
  float r2 = dot(d, d);
  if (r2 > 1) discard_fragment();
  float f = exp(-r2 * 4.5) * (1 - r2) * in.light;
  return l.light.y > 0.5 ? half4(0, 0, 0, half(f)) : half4(half3(in.colour * f), 1);
}

// MARK: what happens

struct LightOut {
  float4 place [[position]];
  float size [[point_size]];
  float3 colour;
};
vertex LightOut skyLightPlace(uint i [[vertex_id]], constant SkyFrame &f [[buffer(0)]],
                              const device SkyPoint *points [[buffer(1)]]) {
  SkyPoint p = points[i];
  float4 v = f.view * float4(p.place.xyz, 1);
  LightOut out;
  out.place = f.lens * v;
  out.place.xy += f.screen.xy * out.place.w;
  float want = p.place.w * f.screen.w / max(0.02, -v.z);
  float px = clamp(want, 1.4, 150 * max(1.0, f.way.w)), e = want / px;
  out.size = px;
  out.colour = p.colour.rgb * p.colour.a * min(4.0, e * e);
  if (-v.z < 0.004) out.place = float4(0, 0, -2, 1);
  return out;
}
fragment half4 skyLightLook(LightOut in [[stage_in]], float2 at [[point_coord]]) {
  float2 d = at * 2 - 1;
  float r2 = dot(d, d);
  if (r2 > 1) discard_fragment();
  return half4(half3(in.colour * (exp(-r2 * 5) * (1 - r2) + 0.6 * exp(-r2 * 40))), 1);
}

// MARK: a collision: every star falls in both pulls

struct TideHow {
  float4 own, other, at, falls;
  float4 lies0, lies1, lies2;
  // the time of the sky, one step, how large the disk is, how many steps
  float4 time;
  // 0 falls, 1 begins, 2 lands; how many stars
  uint4 what;
};
static float skyPull(float3 a, float r2) {
  return a.x / ((r2 + a.y * a.y) * sqrt(1 + r2 / (a.z * a.z)));
}
kernel void skyTide(uint i [[thread_position_in_grid]], constant TideHow &h [[buffer(0)]],
                    const device float4 *orbit [[buffer(1)]], const device float4 *about [[buffer(2)]],
                    device SkyStar *stars [[buffer(3)]]) {
  if (i >= h.what.y) return;
  float3 p = stars[i].place.xyz, v = stars[i].speed.xyz;
  if (h.what.x == 1) {
    float4 o = orbit[i];
    p = skyOrbit(o, about[i], h.time.x) * h.time.z;
    float w = sqrt(skyPull(h.own.xyz, dot(p.xz, p.xz))), one = skyOne(o), k = 1 + 0.08 * (one - 0.5);
    float3x3 lies = float3x3(h.lies0.xyz, h.lies1.xyz, h.lies2.xyz);
    v = lies * float3(-p.z * w * k, p.y * w * (one > 0.5 ? 0.9 : -0.9), p.x * w * k);
    p = lies * p;
  }
  int n = int(h.time.w);
  for (int s = 0; s < n; s++) {
    float3 d = p - h.at.xyz;
    v -= (p * skyPull(h.own.xyz, dot(p, p)) + d * skyPull(h.other.xyz, dot(d, d)) + h.falls.xyz) * h.time.y;
    p += v * h.time.y;
  }
  if (h.what.x == 2) {
    p += h.at.xyz;
    float r = max(length(p.xz), 1e-4);
    v = float3((p.x * v.x + p.z * v.z) / r, v.y, clamp((p.x * v.z - p.z * v.x) / (r * r), -14.0, 14.0));
    p = float3(r, p.y, atan2(p.z, p.x));
  }
  stars[i].place = float4(p, 0);
  stars[i].speed = float4(v, 0);
}

// MARK: other galaxies

struct Other {
  // middle and radius; one side and its kind; the other and its seed; colour and light
  float4 at, side, up, colour;
};
struct OtherOut {
  float4 place [[position]];
  float2 q;
  float kind [[flat]], seed [[flat]], light [[flat]], time [[flat]];
  float3 colour [[flat]];
};
vertex OtherOut skyOtherPlace(uint i [[vertex_id]], uint n [[instance_id]], constant SkyFrame &f [[buffer(0)]],
                              const device Other *all [[buffer(1)]]) {
  Other g = all[n];
  float2 q = float2(i & 1 ? 1 : -1, i & 2 ? 1 : -1);
  float4 v = f.view * float4(g.at.xyz + (g.side.xyz * q.x + g.up.xyz * q.y) * g.at.w, 1);
  OtherOut out;
  out.place = f.lens * v;
  out.place.xy += f.screen.xy * out.place.w;
  out.q = q;
  out.kind = g.side.w;
  out.seed = g.up.w;
  out.light = g.colour.w;
  out.colour = g.colour.rgb;
  out.time = f.gas.w;
  if (g.colour.w < 0.002) out.place = float4(0, 0, -2, 1);
  return out;
}
static float skyHash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
static float skyNoise(float2 p) {
  float2 i = floor(p), f = fract(p);
  f = f * f * (3 - 2 * f);
  return mix(mix(skyHash(i), skyHash(i + float2(1, 0)), f.x),
             mix(skyHash(i + float2(0, 1)), skyHash(i + 1), f.x), f.y);
}
fragment half4 skyOtherLook(OtherOut in [[stage_in]]) {
  float r = length(in.q);
  if (r > 1) discard_fragment();
  float a = atan2(in.q.y, in.q.x) + in.time * 0.006, edge = pow(1 - r, 1.4), seed = in.seed;
  float3 warm = float3(1, 0.8, 0.58), c;
  if (in.kind < 0.5) {
    float s = log(max(r, 0.03)) * (2.6 + 1.6 * seed), m = pow(0.5 + 0.5 * cos((a - s) * 2), 3.0);
    float2 round = float2(cos(a), sin(a)) * r;
    float g = skyNoise(round * 16 + seed * 40), g2 = skyNoise(round * 38 + seed * 90);
    c = warm * (1.5 * exp(-r * r * 70) + 0.34 * exp(-r * 7));
    c += in.colour * (m * (0.35 + 0.9 * g) * (0.6 + 0.8 * g2) * exp(-r * 3) * 0.62 + 0.09 * exp(-r * 3.2));
    c += float3(1, 0.38, 0.55) * smoothstep(0.66, 0.9, g * m) * exp(-r * 2.6) * 0.22;
  } else if (in.kind < 1.5) {
    c = mix(in.colour, warm, 0.65) * (1.1 * exp(-r * r * 46) + 0.4 * exp(-r * 5.4));
  } else {
    float g = skyNoise(in.q * 5.3 + seed * 30), g2 = skyNoise(in.q * 13 + seed * 70);
    c = in.colour * exp(-r * 3) * (g * g * 1.3 + 0.5 * g2 * g) * 1.2;
  }
  return half4(half3(c * edge * in.light), 1);
}

// MARK: planets

static float skyHash3(float3 p) {
  p = fract(p * 0.3183 + 0.1);
  p *= 17;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
static float skyNoise3(float3 x) {
  float3 i = floor(x), f = fract(x);
  f = f * f * (3 - 2 * f);
  return mix(mix(mix(skyHash3(i), skyHash3(i + float3(1, 0, 0)), f.x),
                 mix(skyHash3(i + float3(0, 1, 0)), skyHash3(i + float3(1, 1, 0)), f.x), f.y),
             mix(mix(skyHash3(i + float3(0, 0, 1)), skyHash3(i + float3(1, 0, 1)), f.x),
                 mix(skyHash3(i + float3(0, 1, 1)), skyHash3(i + 1), f.x), f.y), f.z);
}
static float skyFour(float3 p) {
  return 0.5 * skyNoise3(p) + 0.27 * skyNoise3(p * 2.1 + 3) + 0.15 * skyNoise3(p * 4.3 + 7) +
         0.08 * skyNoise3(p * 8.7);
}

// A sphere traced in a square: q from -1 to 1, y upwards. What comes out is light, times how much is covered.
static float4 skyPlanet(float2 q, float aa, float3 A, float3 B, float3 C, float3 sun, float4 how, float4 more) {
  float R = how.x, kind = how.y, seed = how.z, time = how.w, moons = more.x, heat = more.y, hasRing = more.w;
  float4 c = 0;
  float r = length(q) / R;
  float3 L = normalize(sun);
  // (GLSL's mat2(a, b, c, d) has its columns a b and c d: so has this.)
  float2 e = float2x2(float2(0.951, 0.309), float2(-0.309, 0.951)) * q;
  float ring = 0;
  float3 rc = mix(A, B, 0.35);
  if (hasRing > 0) {
    float rr = length(float2(e.x, e.y / 0.27)) / R;
    ring = hasRing * smoothstep(1.35, 1.42, rr) * smoothstep(2.12, 2.02, rr) *
           (0.45 + 0.4 * skyNoise3(float3(rr * 16, 1, seed)));
    c = mix(c, float4(rc, 1), ring * step(0.0, e.y) * 0.7);
  }
  float2x2 lean = float2x2(float2(0.951, -0.309), float2(0.309, 0.951));
  for (int i = 0; i < 6 && float(i) < moons; i++) {
    float k = float(i), at = time * (0.55 - 0.06 * k) + k * 2.1;
    if (sin(at) <= 0) continue;
    float2 m = lean * float2(cos(at), sin(at) * 0.3) * R * (1.28 + 0.17 * k);
    float d = length(q - m);
    c = mix(c, float4(A * (0.55 + 0.45 * smoothstep(0.055, -0.055, dot(q - m, float2(0.6, -0.8)))), 1),
            smoothstep(0.055 + aa, 0.055 - aa, d));
  }
  float there = smoothstep(1 + aa / R, 1 - aa / R, r);
  if (r < 1.02) {
    float z = sqrt(max(0.0, 1 - r * r));
    float3 N = float3(q / R, z);
    float ro = time * 0.16 + seed * 9;
    float3 S = float3(N.x * cos(ro) + N.z * sin(ro), N.y * 0.95 + N.x * 0.31, N.z * cos(ro) - N.x * sin(ro));
    float t;
    if (kind < 0.5) {
      t = skyFour(float3(S.x * 1.1, S.y * 6 + skyFour(S * 2.4 + seed) * 1.7, S.z * 1.1) + seed * 5);
    } else if (kind < 1.5) {
      t = smoothstep(0.36, 0.62, skyFour(S * 2.6 + seed * 7));
    } else {
      t = 1 - abs(2 * skyFour(S * 3.4 + seed * 3) - 1);
    }
    float3 b = mix(C, B, smoothstep(0.2, 0.55, t));
    b = mix(b, A, smoothstep(0.52, 0.86, t));
    float lit = smoothstep(-0.22, 0.95, dot(N, L));
    float3 col = b * (0.07 + 1.12 * lit);
    col *= 1 - hasRing * 0.35 * smoothstep(0.16, 0.0, abs(N.y + 0.18 * N.x - 0.12)) * lit;
    if (heat > 0.01) {
      float crack = smoothstep(0.55, 0.72, skyFour(S * 6 + time * 0.05));
      col += heat * float3(1, 0.28, 0.08) * (crack * 1.6 + 0.25) * (0.7 + 0.3 * sin(time * 1.7));
    }
    col += mix(A, float3(1), 0.3) * pow(1 - z, 3.2) * (0.12 + 0.8 * lit);
    c = mix(c, float4(col, 1), there);
  }
  if (r > 1) {
    float g = exp(-(r - 1) * 8) * 0.34 * smoothstep(0.0, 0.03, 1 / R - r);
    c.rgb += A * g * (1 - c.a) * (0.35 + 0.65 * smoothstep(-0.6, 0.9, dot(normalize(q), L.xy)));
  }
  if (hasRing > 0) c = mix(c, float4(rc * (0.6 + 0.5 * step(e.x * L.x, 0.0)), 1), ring * (1 - step(0.0, e.y)) * 0.86);
  for (int i = 0; i < 6 && float(i) < moons; i++) {
    float k = float(i), at = time * (0.55 - 0.06 * k) + k * 2.1;
    if (sin(at) > 0) continue;
    float2 m = lean * float2(cos(at), sin(at) * 0.3) * R * (1.28 + 0.17 * k);
    float d = length(q - m);
    c = mix(c, float4(A * (0.5 + 0.6 * smoothstep(0.062, -0.062, dot(q - m, float2(0.6, -0.8)))), 1),
            smoothstep(0.062 + aa, 0.062 - aa, d));
  }
  return c * more.z;
}

struct BodyOut {
  float4 place [[position]];
  float2 q;
  uint n [[flat]];
};
vertex BodyOut skyBodyPlace(uint i [[vertex_id]], uint n [[instance_id]], const device SkyBody *all [[buffer(1)]]) {
  float2 q = float2(i & 1 ? 1 : -1, i & 2 ? 1 : -1);
  BodyOut out;
  out.place = float4(all[n].box.xy + q * all[n].box.zw, 0, 1);
  out.q = q;
  out.n = n;
  return out;
}
fragment half4 skyBodyLook(BodyOut in [[stage_in]], const device SkyBody *all [[buffer(1)]]) {
  SkyBody b = all[in.n];
  return half4(skyPlanet(in.q, fwidth(in.q.x) * 1.3, b.light.rgb, b.middle.rgb, b.dark.rgb, b.sun.xyz, b.how, b.more));
}

// A goal list's planet, on the page itself.
[[stitchable]] half4 planetPicture(float2 at, half4 was, float2 size, half4 light, half4 middle, half4 dark,
                                   float4 how, float moons) {
  float2 q = (at / size) * 2 - 1;
  q.y = -q.y;
  // (The colours come as they are on the screen: here they are light.)
  float3 g = float3(2.2), A = pow(float3(light.rgb), g), B = pow(float3(middle.rgb), g), C = pow(float3(dark.rgb), g);
  float4 c = skyPlanet(q, 2.6 / (size.x * 3), A, B, C, float3(-0.5, 0.75, 0.5), how, float4(moons, 0, 1, 0));
  return half4(half3(pow(saturate(c.rgb), float3(1 / 2.2))), half(max(c.a, max(c.r, max(c.g, c.b)) * 0.9)));
}

// MARK: the mark of the icon

struct MarkPoint {
  packed_float3 at;
  packed_float3 normal;
  float along;
};
struct MarkHow {
  float4x4 stands;
  float4 light, dark;
  // how bright, how much of the ring is drawn
  float4 how;
};
struct MarkOut {
  float4 place [[position]];
  float3 normal, seen;
  float along;
};
vertex MarkOut skyMarkPlace(uint i [[vertex_id]], constant SkyFrame &f [[buffer(0)]],
                            constant MarkHow &h [[buffer(1)]], const device MarkPoint *points [[buffer(2)]]) {
  float4 w = h.stands * float4(float3(points[i].at), 1);
  float4 v = f.view * w;
  MarkOut out;
  out.place = f.lens * v;
  out.place.xy += f.screen.xy * out.place.w;
  out.normal = (f.view * float4((h.stands * float4(float3(points[i].normal), 0)).xyz, 0)).xyz;
  out.seen = v.xyz;
  out.along = points[i].along;
  return out;
}
fragment half4 skyMarkLook(MarkOut in [[stage_in]], constant MarkHow &h [[buffer(1)]]) {
  if (in.along > h.how.y) discard_fragment();
  float3 n = normalize(in.normal), v = normalize(-in.seen), l = normalize(float3(-0.5, 0.8, 0.7));
  if (dot(n, v) < 0) n = -n;
  float d = dot(n, l) * 0.5 + 0.5, s = pow(max(0.0, dot(reflect(-l, n), v)), 22.0);
  float rim = pow(1 - max(0.0, dot(n, v)), 3.0);
  float3 c = (mix(h.dark.rgb, h.light.rgb, d * d) * (0.35 + 0.9 * d) + s * 0.55 + rim * h.light.rgb * 0.5) * h.how.x;
  return half4(half3(c), 1);
}

// MARK: the picture is finished

struct Whole {
  float4 place [[position]];
  float2 uv;
};
vertex Whole skyWhole(uint i [[vertex_id]]) {
  float2 q = float2(i == 1 ? 3 : -1, i == 2 ? 3 : -1);
  Whole out;
  out.place = float4(q, 0, 1);
  out.uv = float2(q.x, -q.y) * 0.5 + 0.5;
  return out;
}
constexpr sampler skySoft(filter::linear, address::clamp_to_edge);

static float skyHashGas(float3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
static float skyNoiseGas(float3 x) {
  float3 i = floor(x), f = fract(x);
  f = f * f * (3 - 2 * f);
  return mix(mix(mix(skyHashGas(i), skyHashGas(i + float3(1, 0, 0)), f.x),
                 mix(skyHashGas(i + float3(0, 1, 0)), skyHashGas(i + float3(1, 1, 0)), f.x), f.y),
             mix(mix(skyHashGas(i + float3(0, 0, 1)), skyHashGas(i + float3(1, 0, 1)), f.x),
                 mix(skyHashGas(i + float3(0, 1, 1)), skyHashGas(i + 1), f.x), f.y), f.z);
}
static float skyCloud(float3 p) {
  float a = 0.5, s = 0;
  for (int i = 0; i < 4; i++) {
    s += a * skyNoiseGas(p);
    p = p * 2.03 + float3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}
// Soft colours by the direction one looks in.
fragment half4 skyGas(Whole in [[stage_in]], constant SkyFrame &f [[buffer(0)]]) {
  float2 q = float2(in.uv.x * 2 - 1, 1 - in.uv.y * 2) - f.screen.xy;
  float3 d = normalize(f.right.xyz * q.x * f.gas.x + f.up.xyz * q.y * f.gas.y - f.back.xyz);
  float3 w = float3(skyCloud(d * 1.6 + 3), skyCloud(d * 1.6 + 11), skyCloud(d * 1.6 + 21));
  float a = skyCloud(d * 2.1 + w * 1.5), b = skyCloud(d * 1.7 + w * 1.2 + 31), c = skyCloud(d * 2.6 + w + 57);
  float3 g = float3(0.42, 0.34, 0.78) * pow(smoothstep(0.42, 0.8, a), 1.7) +
             float3(1, 0.42, 0.44) * pow(smoothstep(0.43, 0.78, b), 1.7) * 0.8 +
             float3(0.2, 0.56, 0.58) * pow(smoothstep(0.44, 0.76, c), 1.7) * 0.5;
  return half4(half3(g * f.gas.z), 1);
}
// What is bright, a quarter as large.
fragment half4 skyBright(Whole in [[stage_in]], texture2d<float> all [[texture(0)]],
                         constant SkyFrame &f [[buffer(0)]]) {
  float2 t = f.size.zw;
  float3 c = 0.25 * (all.sample(skySoft, in.uv + t * float2(-1, -1)).rgb + all.sample(skySoft, in.uv + t * float2(1, -1)).rgb +
                     all.sample(skySoft, in.uv + t * float2(-1, 1)).rgb + all.sample(skySoft, in.uv + t).rgb);
  float l = max(c.r, max(c.g, c.b));
  return half4(half3(c * max(0.0, l - 0.35) / max(l, 1e-4)), 1);
}
fragment half4 skyBlur(Whole in [[stage_in]], texture2d<float> all [[texture(0)]], constant float2 &d [[buffer(1)]]) {
  float3 c = all.sample(skySoft, in.uv).rgb * 0.227;
  c += (all.sample(skySoft, in.uv + d * 1.3846).rgb + all.sample(skySoft, in.uv - d * 1.3846).rgb) * 0.3162;
  c += (all.sample(skySoft, in.uv + d * 3.2308).rgb + all.sample(skySoft, in.uv - d * 3.2308).rgb) * 0.0703;
  return half4(half3(c), 1);
}

static float3 skyFilm(float3 x) { return saturate((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)); }

// The sun behind its moon: what is lit of the corona is what is left of the phase.
static float3 skyEclipse(float3 c, float2 at, constant SkyFrame &f) {
  float on = f.moon.w, time = f.gas.w, left = f.sun.z;
  float2 p = (at - f.moon.xy) / f.moon.z;
  p.y = -p.y;
  float r = length(p);
  if (r > 4) return c;
  float a = atan2(p.x, p.y), t = a < 0 ? a + 6.28318 : a;
  float2 sp = p - f.sun.xy;
  float sr = length(sp), su = smoothstep(1.02, 0.96, sr);
  float wave = skyNoise(float2(a * 3 + time * 0.12, r * 2.4 - time * 0.35)) * 0.6 +
               skyNoise(float2(a * 9 - time * 0.09, r * 5 - time * 0.5)) * 0.4;
  float ray = skyNoise(float2(cos(a) * 3.2 + time * 0.05, sin(a) * 3.2)) * 0.65 +
              skyNoise(float2(cos(a) * 7, sin(a) * 7 - time * 0.07)) * 0.35;
  float soft = 0.035 + max(0.0, r - 1) * 1.3, end = left * 6.28318;
  float lit = left > 0.999 ? 1 : smoothstep(end + soft * 0.4, end - soft, t) * smoothstep(0.0, soft, t);
  float over = max(0.0, r - 1);
  float corona = exp(-over * mix(7.0, 2.6, ray)) * (0.25 + 1.15 * ray * wave * 1.6) * step(0.98, r);
  float3 colour = f.corona.rgb;
  float3 e = mix(colour, float3(1, 0.95, 0.86), exp(-over * 11)) * corona * (0.16 + 1.15 * lit) * f.sun.w;
  e += colour * exp(-abs(r - 1.012) * 70) * (0.25 + 3.4 * lit) * f.sun.w;
  float grain = skyNoise(sp * 7 + time * 0.15) * 0.5 + skyNoise(sp * 17 - time * 0.1) * 0.5;
  float deep = sqrt(max(0.0, 1 - sr * sr));
  e += su * mix(float3(1, 0.42, 0.12), float3(1, 0.86, 0.58), deep) * (1 + 0.7 * grain) * 1.7;
  e += colour * exp(-max(0.0, sr - 1) * 5) * 0.55 * saturate(length(f.sun.xy) * 1.8);
  float2 head = p - float2(sin(end), cos(end)) * 1.012;
  e += float3(1, 0.96, 0.88) * exp(-dot(head, head) * 420) * 3.4 * f.sun.w;
  c = c * (1 - on * 0.55 * exp(-over * 1.5)) + e * on;
  float3 moon = float3(0.0065, 0.0048, 0.019) +
                float3(0.022, 0.016, 0.06) * smoothstep(0.55, 1.0, r) * (0.5 + 0.5 * skyNoise(p * 4));
  return mix(c, moon, smoothstep(1.012, 0.99, r) * on);
}

fragment half4 skyTogether(Whole in [[stage_in]], texture2d<float> all [[texture(0)]],
                           texture2d<float> glow [[texture(1)]], texture2d<float> gas [[texture(2)]],
                           constant SkyFrame &f [[buffer(0)]]) {
  float3 c = all.sample(skySoft, in.uv).rgb + gas.sample(skySoft, in.uv).rgb + glow.sample(skySoft, in.uv).rgb * f.look.y;
  float2 d = (in.uv - f.core.xy) * f.size.xy;
  float r2 = dot(d, d) / (f.core.z * f.core.z);
  c += float3(1, 0.67, 0.35) * f.core.w * (0.9 * exp(-r2 * 9) + 0.35 * exp(-r2 * 1.6) + 0.08 * exp(-r2 * 0.25));
  c = max(c, float3(0));
  if (f.moon.w > 0) c = skyEclipse(c, in.uv * f.size.xy, f);
  c += f.look.z * float3(1, 0.9, 0.74);
  c = skyFilm(c * f.look.x + float3(0.0012, 0.0009, 0.0037));
  float2 q = in.uv - 0.5;
  c *= 1 - 0.35 * dot(q, q);
  c = pow(c, float3(1 / 2.2));
  // against bands
  c += (skyHash(in.place.xy) - 0.5) / 255;
  c = mix(c, float3(7, 6, 21) / 255, f.look.w);
  return half4(half3(c), 1);
}
