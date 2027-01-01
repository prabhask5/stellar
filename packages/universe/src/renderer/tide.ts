/**
 * The stars of a collision (collision.ts). Each has a place and a speed, and falls in the pull
 * of both galaxies: a vertex shader works out the next step of every one and writes it into a
 * buffer (transform feedback), which the sky is then drawn from. The CPU touches no star.
 *
 * It begins with every star on its circle in the spiral, and ends with every star back on it:
 * they are let go of where they are, keep the speed they have, and come down on their place.
 */
import { type Collision, HALO, LANDS_S, OTHER_SIZE } from "./collision.ts";
import type { GL, PointBuffer, Program } from "./gl.ts";
import { ORBIT } from "./shaders.ts";

/** The most time of the stars in one step: the middle goes round in half a second. */
const STEP_S = 0.011;
const MOST_STEPS = 6;
const FLOATS = 6;

/** What `uDo` asks for: a step, their places in the spiral, or to be let go of. */
const FALL = 0;
const BEGIN = 1;
const LAND = 2;

export const TIDE_VS = `
layout(location=0) in vec4 aO; layout(location=1) in vec4 aP; layout(location=2) in vec3 aS; layout(location=3) in vec3 aV;
uniform float uT,uH,uSize; uniform int uDo,uN; uniform vec3 uOwn,uOther,uAt,uFalls; uniform mat3 uM; out vec3 oS; out vec3 oV;
${ORBIT}
float pull(vec3 a,float r2){ return a.x/((r2+a.y*a.y)*sqrt(1.0+r2/(a.z*a.z))); }
void main(){ vec3 p=aS,v=aV;
 if(uDo==${BEGIN}){ p=orbit(uT)*uSize; float w=sqrt(pull(uOwn,p.x*p.x+p.z*p.z)), h=fract(sin(aO.w*91.7+aO.x*37.3)*4373.1), k=1.0+.08*(h-.5);
  v=uM*vec3(-p.z*w*k,p.y*w*(h>.5?.9:-.9),p.x*w*k); p=uM*p; }
 for(int i=0;i<uN;i++){ vec3 d=p-uAt; v-=(p*pull(uOwn,dot(p,p))+d*pull(uOther,dot(d,d))+uFalls)*uH; p+=v*uH; }
 if(uDo==${LAND}){ p+=uAt; float r=max(length(p.xz),1e-4); v=vec3((p.x*v.x+p.z*v.z)/r,v.y,clamp((p.x*v.z-p.z*v.x)/(r*r),-14.0,14.0)); p=vec3(r,p.y,atan(p.z,p.x)); }
 oS=p; oV=v; gl_Position=vec4(0.0); }`;
export const TIDE_FS = "out vec4 o; void main(){ o=vec4(0.0); }";
export const TIDE_OUT = ["oS", "oV"] as const;

/** The points of a layer, and how many of them. */
export interface Part {
  points: PointBuffer;
  count: number;
}

interface Swarm {
  count: number;
  /** One is read while the other is written. */
  buffers: [WebGLBuffer, WebGLBuffer];
  vaos: [WebGLVertexArrayObject, WebGLVertexArrayObject];
}

export class Tide {
  private readonly gl: GL;
  private readonly program: Program;
  private readonly feedback: WebGLTransformFeedback;
  /** The layers of our disk, and of the one that comes in. */
  private readonly swarms: readonly [Swarm[], Swarm[]];
  private from: 0 | 1 = 0;
  private landed = false;
  /** The scene's time when they were let go of. */
  landedAt = 0;

  constructor(gl: GL, program: Program, ours: readonly Part[], others: readonly Part[]) {
    this.gl = gl;
    this.program = program;
    this.feedback = gl.createTransformFeedback();
    const swarm = (part: Part): Swarm => {
      const buffers = [gl.createBuffer(), gl.createBuffer()] as Swarm["buffers"];
      const vaos = buffers.map((buffer) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        for (let i = 0; i < 2; i++) {
          gl.bindBuffer(gl.ARRAY_BUFFER, part.points.buffers[i] ?? null);
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 0, 0);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, part.count * FLOATS * 4, gl.DYNAMIC_COPY);
        for (let i = 0; i < 2; i++) {
          gl.enableVertexAttribArray(2 + i);
          gl.vertexAttribPointer(2 + i, 3, gl.FLOAT, false, FLOATS * 4, i * 12);
        }
        return vao;
      }) as Swarm["vaos"];
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return { count: part.count, buffers, vaos };
    };
    this.swarms = [ours.map(swarm), others.map(swarm)];
  }

  /** What a layer is drawn from now. */
  layer(galaxy: 0 | 1, i: number): WebGLVertexArrayObject {
    return this.swarms[galaxy][i]!.vaos[this.from];
  }

  /** Every star at its place in the spiral, on the circle that the pull there holds it on. */
  begin(c: Collision, time: number): void {
    this.landed = false;
    this.pass(c, BEGIN, 0, 0, time);
  }

  /** Moves them by the time they are owed. */
  step(c: Collision, time: number): void {
    if (this.landed) return;
    if (c.owed > 0) {
      const n = Math.min(MOST_STEPS, Math.ceil(c.owed / STEP_S));
      this.pass(c, FALL, n, Math.min(c.owed / n, STEP_S * 1.6), time);
      c.owed = 0;
    }
    if (c.since < LANDS_S) return;
    this.pass(c, LAND, 0, 0, time);
    this.landed = true;
    this.landedAt = time;
  }

  private pass(c: Collision, what: number, n: number, h: number, time: number): void {
    const { gl, from } = this;
    const u = this.program.uniforms;
    const to = from ? 0 : 1;
    gl.useProgram(this.program.program);
    gl.uniform1i(u.uDo ?? null, what);
    gl.uniform1i(u.uN ?? null, n);
    gl.uniform1f(u.uH ?? null, h);
    gl.uniform1f(u.uT ?? null, time);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
    const [x, y, z] = c.core as unknown as [number, number, number];
    for (let g = 0 as 0 | 1; ; g = 1) {
      const own = HALO[g];
      const other = HALO[g ? 0 : 1];
      const falls = c.falls[g];
      const land = what === LAND;
      // Where the other one is, seen from here; and to land, where this one is in the world.
      const s = land ? (g ? 1 : 0) : g ? -1 : 1;
      gl.uniform3f(u.uOwn ?? null, own[0], own[1], own[2]);
      gl.uniform3f(u.uOther ?? null, other[0], other[1], other[2]);
      gl.uniform3f(u.uAt ?? null, x * s, y * s, z * s);
      gl.uniform3f(u.uFalls ?? null, falls[0]!, falls[1]!, falls[2]!);
      gl.uniform1f(u.uSize ?? null, g ? OTHER_SIZE : 1);
      gl.uniformMatrix3fv(u.uM ?? null, false, g ? c.turned : UPRIGHT);
      const swarms = this.swarms[g];
      for (let i = 0; i < swarms.length; i++) {
        const swarm = swarms[i]!;
        gl.bindVertexArray(swarm.vaos[from]);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, swarm.buffers[to]);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, swarm.count);
        gl.endTransformFeedback();
      }
      if (g) break;
    }
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindVertexArray(null);
    this.from = to;
  }

  dispose(): void {
    const { gl } = this;
    for (const swarm of this.swarms.flat()) {
      for (const b of swarm.buffers) gl.deleteBuffer(b);
      for (const v of swarm.vaos) gl.deleteVertexArray(v);
    }
    gl.deleteTransformFeedback(this.feedback);
  }
}

const UPRIGHT = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
