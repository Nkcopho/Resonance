// ---------------------------------------------------------------------------
// Fragment: the shader prelude every sketch runs inside, the slider
// annotation parser, and the starter sketches.
//
// A sketch writes `outColor` in main(), or defines Shadertoy's
// mainImage(out vec4, in vec2), which is wired up automatically.
// `uniform float uName; // min, max, default` becomes a slider,
// `uniform float uName; // toggle, 1` a switch (0 or 1), and
// `uniform vec3 uName; // color #ff6a00` a colour picker.
// ---------------------------------------------------------------------------
export const PRELUDE = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform vec4 uMouse;
uniform int uFrame;
uniform vec4 uAudio;
uniform vec3 uBg, uInk, uAccent;
// colour effects: fxRamp(t) walks the palette ramp (0..1 wraps); fxInk(t) is
// fxRamp(t) when Colour is set to Ramp or Spectrum, plain uInk otherwise
uniform vec3 uRamp[16];
uniform float uFxOn;
vec3 fxRamp(float t) { t = fract(t) * 16.0; int i = int(floor(t)); return mix(uRamp[i], uRamp[(i + 1) % 16], fract(t)); }
vec3 fxInk(float t) { return uFxOn > 0.5 ? fxRamp(t) : uInk; }
#define iResolution vec3(uResolution, 1.0)
#define iTime uTime
#define iMouse uMouse
#define iFrame uFrame
out vec4 outColor;
`;
export const PRELUDE_LINES = PRELUDE.split('\n').length - 1;

export function assemble(src: string): string {
  const body = src.replace(/^\s*#version[^\n]*\n/, '').replace(/^\s*precision\s+\w+\s+float\s*;/m, '');
  const st = /\bvoid\s+mainImage\s*\(/.test(body) && !/\bvoid\s+main\s*\(\s*\)/.test(body);
  return PRELUDE + body + (st ? '\nvoid main() { mainImage(outColor, gl_FragCoord.xy); }\n' : '');
}

export interface SliderDef { name: string; min: number; max: number; def: number; label: string }
export interface ToggleDef { name: string; def: number; label: string }
export interface ColorDef { name: string; def: string; label: string }

const nice = (name: string, label: string | undefined) => {
  const l = (label || '').trim() || name.replace(/^u(?=[A-Z])/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  return l.charAt(0).toUpperCase() + l.slice(1);
};

/** `// toggle[, 0|1][, label]` after a float uniform */
export function parseToggles(src: string): ToggleDef[] {
  const out: ToggleDef[] = [];
  const re = /uniform\s+float\s+(\w+)\s*;\s*\/\/\s*toggle\b\s*(?:,\s*([01]))?\s*(?:,\s*([^\n]*))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ name: m[1], def: m[2] === '1' ? 1 : 0, label: nice(m[1], m[3]) });
  return out;
}

/** `// color #rrggbb[, label]` after a vec3 uniform */
export function parseColors(src: string): ColorDef[] {
  const out: ColorDef[] = [];
  const re = /uniform\s+vec3\s+(\w+)\s*;\s*\/\/\s*colou?r\b\s*(#[0-9a-fA-F]{6})?\s*(?:,\s*([^\n]*))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ name: m[1], def: (m[2] || '#ffffff').toLowerCase(), label: nice(m[1], m[3]) });
  return out;
}

export function parseSliders(src: string): SliderDef[] {
  const out: SliderDef[] = [];
  const re = /uniform\s+float\s+(\w+)\s*;\s*\/\/\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*(?:,\s*(-?[\d.]+))?\s*(?:,\s*([^\n]*))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const min = Number(m[2]), max = Number(m[3]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) continue;
    const def = m[4] !== undefined ? Number(m[4]) : (min + max) / 2;
    const label = (m[5] || '').trim() || m[1].replace(/^u(?=[A-Z])/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    out.push({ name: m[1], min, max, def: Number.isFinite(def) ? def : min, label: label.charAt(0).toUpperCase() + label.slice(1) });
  }
  return out;
}

export interface Sketch { id: string; name: string; blurb: string; code: string }

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
`;

export const SKETCHES: Sketch[] = [
  {
    id: 'rings',
    name: 'Ink rings',
    blurb: 'Contour rings bent by noise',
    code: `// Contour rings bent by noise, in the suite palette.
// uBg, uInk, uAccent follow the palette you pick.
uniform float uRings; // 4, 60, 22, rings
uniform float uWarp; // 0, 2, 0.6, warp
uniform float uSpeed; // 0, 2, 0.3, speed
uniform float uHot; // toggle, 1, accent rings
${NOISE}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float t = uTime * uSpeed;
  float n = fbm(p * 2.5 + vec2(t, -t * 0.7));
  float d = length(p) + (n - 0.5) * uWarp;
  float r = fract(d * uRings);
  float w = fwidth(d * uRings) * 1.2;
  float line = smoothstep(0.5 - w - 0.06, 0.5 - 0.06, r) - smoothstep(0.5 + 0.06, 0.5 + w + 0.06, r);
  float hot = step(0.93, fract(floor(d * uRings) * 0.618)) * uHot;
  outColor = vec4(mix(uBg, mix(fxInk(d * 0.8 - t * 0.1), uAccent, hot), line), 1.0);
}
`,
  },
  {
    id: 'warp',
    name: 'Domain warp',
    blurb: 'Noise feeding noise: marbled clouds',
    code: `// Domain warping (noise of noise), after Inigo Quilez's articles.
uniform float uScale; // 0.5, 6, 2.2, scale
uniform float uWarp; // 0, 6, 3.5, warp
uniform float uContrast; // 0.5, 3, 1.4, contrast
${NOISE}
void main() {
  vec2 p = gl_FragCoord.xy / uResolution.y * uScale;
  float t = uTime * 0.08;
  vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p + uWarp * q + vec2(1.7, 9.2)), fbm(p + uWarp * q + vec2(8.3, 2.8) + t));
  float f = fbm(p + uWarp * r);
  f = clamp((f - 0.5) * uContrast + 0.5, 0.0, 1.0);
  vec3 col = mix(uBg, fxInk(length(r) * 0.8), f);
  col = mix(col, uAccent, smoothstep(0.55, 0.9, length(q)) * 0.7);
  outColor = vec4(col, 1.0);
}
`,
  },
  {
    id: 'blob',
    name: 'Raymarched blob',
    blurb: 'A lit 3D form that swells with the sound',
    code: `// A signed-distance blob, raymarched and lit. Turn the mic on in the
// inspector and uAudio (bass, mid, treble, level) makes it pulse.
uniform float uMorph; // 0, 1, 0.5, morph
uniform float uSpin; // 0, 2, 0.4, spin
uniform float uGloss; // 1, 64, 24, gloss

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdf(vec3 p) {
  p.xz *= rot(uTime * uSpin);
  p.xy *= rot(uTime * uSpin * 0.7);
  float s = length(p) - 1.0 - uAudio.x * 0.35;
  float b = length(max(abs(p) - 0.75, 0.0)) - 0.2;
  float d = mix(s, b, uMorph);
  return d + sin(p.x * 6.0 + uTime) * sin(p.y * 6.0) * sin(p.z * 6.0) * (0.06 + uAudio.y * 0.2);
}
vec3 normal(vec3 p) {
  vec2 e = vec2(1e-3, 0);
  return normalize(vec3(sdf(p + e.xyy) - sdf(p - e.xyy), sdf(p + e.yxy) - sdf(p - e.yxy), sdf(p + e.yyx) - sdf(p - e.yyx)));
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec3 ro = vec3(0, 0, 3.6), rd = normalize(vec3(uv, -1.6));
  float t = 0.0;
  for (int i = 0; i < 96; i++) {
    float d = sdf(ro + rd * t);
    if (d < 1e-3 || t > 8.0) break;
    t += d * 0.8;
  }
  vec3 col = uBg;
  if (t < 8.0) {
    vec3 p = ro + rd * t, n = normal(p);
    vec3 l = normalize(vec3(-0.6, 0.8, 0.6));
    float diff = max(dot(n, l), 0.0);
    float spec = pow(max(dot(reflect(-l, n), -rd), 0.0), uGloss);
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    col = mix(uBg, uInk, 0.25 + 0.75 * diff) + spec * 0.6 + rim * uAccent * 0.8;
  }
  outColor = vec4(col, 1.0);
}
`,
  },
  {
    id: 'moire',
    name: 'Moiré',
    blurb: 'Two line gratings drifting over each other',
    code: `// Two sets of fine lines slide over each other; interference does the rest.
uniform float uFreq; // 40, 400, 180, line density
uniform float uAngle; // 0, 0.5, 0.06, angle between
uniform float uBend; // 0, 1, 0.3, bend

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float grating(vec2 p) {
  float x = p.x * uFreq / 6.2832 + sin(p.y * 3.0 + uTime * 0.4) * uBend;
  float d = abs(fract(x) - 0.5);
  float w = fwidth(x);
  return smoothstep(0.4 - w, 0.4 + w, d);
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float a = grating(p);
  float b = grating(rot(uAngle + sin(uTime * 0.1) * 0.02) * p * 1.01);
  float ink = max(a, b);
  outColor = vec4(mix(uBg, mix(fxInk(length(p)), uAccent, a * b), ink), 1.0);
}
`,
  },
  {
    id: 'truchet',
    name: 'Truchet flow',
    blurb: 'Quarter-circle tiles, flowing',
    code: `// Random quarter-circle tiles form endless winding paths.
uniform float uTiles; // 3, 30, 10, tiles
uniform float uWidth; // 0.02, 0.3, 0.12, line width
uniform float uFlow; // 0, 3, 1, flow speed

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec2 p = gl_FragCoord.xy / uResolution.y * uTiles;
  vec2 id = floor(p), f = fract(p) - 0.5;
  float h = hash(id);
  if (h < 0.5) f.x = -f.x;
  vec2 c = f.x > -f.y ? vec2(0.5) : vec2(-0.5);
  float d = abs(length(f - c) - 0.5);
  float ang = atan(f.y - c.y, f.x - c.x);
  float dash = step(0.5, fract(ang * 2.0 / 3.14159 + uTime * uFlow * (h < 0.5 ? 1.0 : -1.0)));
  float w = fwidth(d);
  float line = 1.0 - smoothstep(uWidth - w, uWidth + w, d);
  vec3 col = mix(uBg, mix(fxInk(hash(id + 7.0)), uAccent, dash * step(0.85, hash(id + 3.0))), line);
  outColor = vec4(col, 1.0);
}
`,
  },
  {
    id: 'shadertoy',
    name: 'Shadertoy style',
    blurb: 'mainImage() works as-is: paste and play',
    code: `// Paste code that defines mainImage(): iTime, iResolution, iMouse and
// iFrame are provided. Drag on the stage to move iMouse.
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  vec2 m = iMouse.z > 0.0 ? iMouse.xy / iResolution.xy : vec2(0.5);
  float d = length(uv - m);
  vec3 col = 0.5 + 0.5 * cos(iTime + uv.xyx * 3.0 + vec3(0, 2, 4));
  col *= smoothstep(0.0, 0.02, abs(fract(d * 12.0 - iTime * 0.5) - 0.5) - 0.1);
  fragColor = vec4(col, 1.0);
}
`,
  },
];

export const BLANK = `// A new sketch. outColor is the pixel; uTime, uResolution, uMouse,
// uAudio (bass, mid, treble, level) and the palette (uBg, uInk, uAccent)
// are ready to use. A comment after a float uniform makes a slider:
uniform float uSize; // 1, 40, 8, size

void main() {
  vec2 p = gl_FragCoord.xy / uResolution.y;
  float v = 0.5 + 0.5 * sin(p.x * uSize + uTime) * sin(p.y * uSize - uTime);
  outColor = vec4(mix(uBg, uInk, v), 1.0);
}
`;
