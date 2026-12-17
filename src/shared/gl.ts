// ---------------------------------------------------------------------------
// Small WebGL2 toolkit shared by the GPU tools (Morphogen, Fragment):
// context creation, shader compiling with readable errors, a full-screen
// triangle, and float render targets for ping-pong simulations.
// WebGL2 runs in every current browser and in the desktop web views
// (WebKit, WebView2); float colour buffers fall back to half floats.
// ---------------------------------------------------------------------------
export interface GL {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  /** 'f32' | 'f16' | null (no renderable float targets: simulations can't run) */
  floatKind: 'f32' | 'f16' | null;
  quad(): void;
}

export const FULLSCREEN_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

export function createGL(canvas: HTMLCanvasElement, opts: WebGLContextAttributes = {}): GL | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true, ...opts });
  if (!gl) return null;
  const f32 = gl.getExtension('EXT_color_buffer_float');
  const f16 = f32 ? null : gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('OES_texture_float_linear');
  const floatKind = f32 ? 'f32' : f16 ? 'f16' : null;
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  // one big triangle covers the viewport with no diagonal seam
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return { gl, canvas, floatKind, quad: () => gl.drawArrays(gl.TRIANGLES, 0, 3) };
}

export interface CompileError { line: number; message: string }

/** parse driver logs ("ERROR: 0:12: ...") into line-numbered messages */
export function parseLog(log: string, lineOffset = 0): CompileError[] {
  const out: CompileError[] = [];
  for (const raw of log.split('\n')) {
    const m = raw.match(/(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)/);
    if (m) out.push({ line: Math.max(1, Number(m[1]) - lineOffset), message: m[2].trim() });
    else if (raw.trim() && !out.length) out.push({ line: 0, message: raw.trim() });
  }
  return out;
}

export type ProgramResult = { program: WebGLProgram; errors: null } | { program: null; errors: CompileError[] };

export function compileProgram(gl: WebGL2RenderingContext, vs: string, fs: string, fsLineOffset = 0): ProgramResult {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const v = make(gl.VERTEX_SHADER, vs);
  const f = make(gl.FRAGMENT_SHADER, fs);
  if (!gl.getShaderParameter(f, gl.COMPILE_STATUS)) {
    const errors = parseLog(gl.getShaderInfoLog(f) ?? 'Shader did not compile', fsLineOffset);
    gl.deleteShader(v); gl.deleteShader(f);
    return { program: null, errors: errors.length ? errors : [{ line: 0, message: 'Shader did not compile' }] };
  }
  const p = gl.createProgram()!;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  gl.deleteShader(v); gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(p) ?? 'Program did not link';
    gl.deleteProgram(p);
    return { program: null, errors: [{ line: 0, message: msg }] };
  }
  return { program: p, errors: null };
}

/** compile or throw: for the tools' own fixed shaders */
export function mustCompile(gl: WebGL2RenderingContext, fs: string, vs = FULLSCREEN_VS): WebGLProgram {
  const r = compileProgram(gl, vs, fs);
  if (!r.program) throw new Error(r.errors.map((e) => `${e.line}: ${e.message}`).join('\n'));
  return r.program;
}

export interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }

export function createTarget(g: GL, w: number, h: number, filter: 'linear' | 'nearest' = 'linear', data?: Float32Array): Target {
  const { gl } = g;
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const internal = g.floatKind === 'f32' ? gl.RGBA32F : g.floatKind === 'f16' ? gl.RGBA16F : gl.RGBA8;
  const type = g.floatKind === 'f32' ? gl.FLOAT : g.floatKind === 'f16' ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  // half-float textures can't take Float32Array uploads: seed those with a shader instead
  const upload = g.floatKind === 'f32' ? data ?? null : null;
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, upload);
  const f = filter === 'linear' && (g.floatKind !== 'f32' || gl.getExtension('OES_texture_float_linear')) ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target | null) {
  if (!t) return;
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fb);
}

/** '#RRGGBB' -> [r,g,b] 0..1 */
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

/** canvas size in device pixels for its CSS box, capped */
export function fitCanvas(canvas: HTMLCanvasElement, maxDpr = 2, scale = 1): boolean {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1) * scale;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}

/** run `draw` into an offscreen RGBA8 target of any size and return it as a 2D canvas (exports) */
export function renderToCanvas(gl: WebGL2RenderingContext, w: number, h: number, draw: (fb: WebGLFramebuffer, w: number, h: number) => void): HTMLCanvasElement {
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  w = Math.min(w, max); h = Math.min(h, max);
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  draw(fb, w, h);
  const px = new Uint8Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const c2 = out.getContext('2d')!;
  const img = c2.createImageData(w, h);
  // GL rows run bottom-up
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  c2.putImageData(img, 0, 0);
  return out;
}
