/** Tiny WebGL2 helpers: programs with their uniform locations, point buffers, render targets. */
import { HEADER } from "./shaders.ts";

export type GL = WebGL2RenderingContext;

export interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

/**
 * Begins to make a program and does not wait for it: a graphics card makes many side by side. It can
 * be drawn with after `finishPrograms`.
 */
export function beginProgram(
  gl: GL,
  vertex: string,
  fragment: string,
  /** What the vertex shader writes into a buffer, one after another. */
  writes?: readonly string[],
): Program {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("universe: no shader");
    gl.shaderSource(shader, HEADER + source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // The shader lives on in the program; flag it so it goes when the program does.
    gl.deleteShader(shader);
  }
  if (writes) gl.transformFeedbackVaryings(program, writes, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  return { program, uniforms: {} };
}

/** Whether the card is through with all of them. To ask for more than that would stop it until it is. */
export function programsMade(gl: GL, programs: readonly Program[]): boolean {
  const asks = gl.getExtension("KHR_parallel_shader_compile");
  return (
    !asks ||
    gl.isContextLost() ||
    programs.every((p) => gl.getProgramParameter(p.program, asks.COMPLETION_STATUS_KHR))
  );
}

export function finishPrograms(gl: GL, programs: readonly Program[]): void {
  for (const { program, uniforms } of programs) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`universe: ${gl.getProgramInfoLog(program) ?? "program did not link"}`);
    const count = Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i)?.name;
      // An array is reported as `name[0]`; it is set by its plain name.
      if (name) uniforms[name.replace("[0]", "")] = gl.getUniformLocation(program, name);
    }
  }
}

export interface PointBuffer {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
}

/** A vertex array of float attributes, one buffer each: [data, components]. */
export function createPoints(
  gl: GL,
  attributes: readonly (readonly [Float32Array, number])[],
  usage: number = gl.STATIC_DRAW,
): PointBuffer {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = attributes.map(([data, size], location) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return buffer;
  });
  gl.bindVertexArray(null);
  return { vao, buffers };
}

/**
 * One quad (a strip of four corners in attribute 0) per instance, whose other attributes lie
 * one after another in `data`: `sizes` floats each, `stride` floats together.
 */
export function createInstances(
  gl: GL,
  data: Float32Array,
  stride: number,
  sizes: readonly number[],
): PointBuffer & { count: number } {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const instances = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  let offset = 0;
  sizes.forEach((size, i) => {
    gl.enableVertexAttribArray(i + 1);
    gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(i + 1, 1);
    offset += size;
  });
  gl.bindVertexArray(null);
  return { vao, buffers: [corners, instances], count: data.length / stride };
}

export function deletePoints(gl: GL, points: PointBuffer | null): void {
  if (!points) return;
  for (const b of points.buffers) gl.deleteBuffer(b);
  gl.deleteVertexArray(points.vao);
}

export interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

/**
 * A colour render target. `hdr` asks for half-float; the caller learns from the return value
 * whether the device really gave one (the framebuffer can still be incomplete).
 */
export function createTarget(gl: GL, width: number, height: number, hdr: boolean): Target | null {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (hdr)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete =
    gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost();
  if (!complete) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    return null;
  }
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { texture, framebuffer, width, height };
}

export function deleteTarget(gl: GL, target: Target | null): void {
  if (!target) return;
  gl.deleteTexture(target.texture);
  gl.deleteFramebuffer(target.framebuffer);
}
