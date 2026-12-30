// Draws the pedalboard in 3D with plain WebGL2, only when something changes.
import { PEDALS, type Kind, type PedalState } from '../fx/pedals';
import { add, apply, ident, lookAt, move, mul, norm, ortho, perspective, sub, times, type M4, type V3 } from './math';
import { cable, roundedBox, type Mesh } from './mesh';
import { facing, jackAt, ledAt, MESHES, partsOf, shapeOf, spotAt, type KnobSpot, type Look, type Part, type Shape } from './models';
import { drawPrint, lettering } from './prints';

const VERT = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n;
uniform mat4 uM, uVP;
out vec3 vW, vN, vL, vLN;
void main(){ vec4 w=uM*vec4(p,1.); vW=w.xyz; vL=p; vLN=n; mat3 m=mat3(uM); vN=mat3(cross(m[1],m[2]),cross(m[2],m[0]),cross(m[0],m[1]))*n; gl_Position=uVP*w; }`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vW,vN,vL,vLN; out vec4 o;
uniform vec3 uEye,uKey,uColor; uniform float uMetal,uRough,uGlow; uniform vec4 uSel; uniform vec3 uHue; uniform float uBump; uniform int uPat; uniform vec4 uRect; uniform sampler2D uPrint;
uniform sampler2DShadow uShadow; uniform mat4 uLVP; uniform vec4 uBox[20]; uniform int uN; uniform vec4 uLed;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float band(float v,float half_,float soft){ return smoothstep(half_+soft,half_-soft,abs(v)); }
// A photo studio: one big soft light above, a strip on each side, and a dark room.
vec3 room(vec3 d,float r){
  float s=.05+r*1.1; vec3 c=mix(vec3(.018),vec3(.1,.1,.105),smoothstep(-.3,1.,d.y));
  if(d.y>.02){ vec2 q=d.xz/d.y; c+=vec3(1.,.98,.95)*2.6/(1.+r*1.6)*band(q.x,1.25,s)*band(q.y+.55,.42,s); c+=vec3(.8,.88,1.)*.55/(1.+r)*band(q.x,2.2,s)*band(q.y-1.7,.25,s); }
  if(abs(d.x)>.05){ vec2 q=vec2(d.z,d.y-.12)/abs(d.x); vec3 k=d.x<0.?vec3(1.,.62,.36):vec3(.62,.55,1.); c+=k*1.1/(1.+r)*band(q.x,1.6,s)*band(q.y-.3,.2,s); }
  return c;
}
float lit(vec3 w,vec3 n){
  vec4 q=uLVP*vec4(w+n*.09,1.); vec3 s=q.xyz/q.w*.5+.5; if(s.x<0.||s.x>1.||s.y<0.||s.y>1.) return 1.;
  float a=hash(gl_FragCoord.xy)*6.28, sum=0.; vec2 t=1.6/vec2(textureSize(uShadow,0));
  for(int i=0;i<12;i++){ float k=float(i)*2.4+a, r=sqrt((float(i)+.5)/12.)*1.9; sum+=texture(uShadow,vec3(s.xy+vec2(cos(k),sin(k))*r*t,s.z-.0009)); }
  return sum/12.;
}
vec3 film(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec3 n=normalize(vN), v=normalize(uEye-vW); if(dot(n,v)<0.) n=-n;
  vec3 base=uColor; float metal=uMetal, rough=uRough, ao=1., ink_=0.;
  bool top=vLN.y>.7;
  if(uPat==1&&top){ float g=fract(vL.z*2.6); float h=smoothstep(.0,.2,g)*smoothstep(.9,.7,g); base*=.72+.36*h; ao=.8+.2*h; }
  if(uPat==5&&top){ float g=fract(vL.x*2.6+.5); float h=smoothstep(.0,.16,g)*smoothstep(.74,.56,g); base*=.35+1.1*h; ao=.5+.5*h; }
  if(uPat==2){ float b=noise(vec2(vL.x*.9,vL.z*46.))+.5*noise(vec2(vL.x*2.,vL.z*120.)); base*=.84+.2*b; rough+=.1*b; n=normalize(n+vec3(0,0,(b-.75)*.05)); }
  if(uPat==3){ vec2 q=(top?vL.xz:vec2(vL.x+vL.z,vL.y))*34.; vec2 id=floor(q); float h=hash(id); float far=clamp(24./length(uEye-vW)-.1,0.,1.); n=normalize(n+(vec3(hash(id+3.),hash(id+7.),h)-.5)*.1*far); base*=1.+(h-.5)*.16*far; }
  if(uPat==6){ vec2 q=(top?vL.xz:vec2(vL.x+vL.z,vL.y))*58.; vec2 id=floor(q); float h=hash(id), far=clamp(26./length(uEye-vW)-.15,0.,1.); n=normalize(n+(vec3(hash(id+3.),hash(id+7.),hash(id+11.))-.5)*.34*far); base*=1.+(1.5*h*h-.5)*.6*far; base+=vec3(.09,.075,.03)*step(.95,h)*far; }
  if(uPat==7){ vec2 q=(top?vL.xz:vec2(vL.x+vL.z,vL.y))*(uBump<.3?16.:7.); float e=.12, f=noise(q)+.5*noise(q*2.3), far=clamp(40./length(uEye-vW)-.1,0.,1.); n=normalize(n+vec3(f-noise(q+vec2(e,0))-.5*noise((q+vec2(e,0))*2.3),0.,f-noise(q+vec2(0,e))-.5*noise((q+vec2(0,e))*2.3))*uBump*far); }
  if(uPat==4){ float f=noise(vW.xz*7.)*.5+noise(vW.xz*23.)*.5; base*=.7+.6*f; n=normalize(n+vec3(f-.5,0.,noise(vW.zx*19.)-.5)*.35);
    for(int i=0;i<uN;i++){ vec2 q=abs(vW.xz-uBox[i].xy)-uBox[i].zw+.4; float d=length(max(q,0.))+min(max(q.x,q.y),0.); ao*=1.-.72*exp(-max(d,0.)*1.05); } }
  if(uRect.z>0.&&top){ vec4 t=texture(uPrint,vL.xz/uRect.xy+.5); if(t.a>.004){ vec3 ink=pow(t.rgb/t.a,vec3(2.2)); base=mix(base,ink,t.a); metal*=1.-t.a; rough=mix(rough,.6,t.a); ink_=t.a; } }
  rough=clamp(rough,.05,1.);
  vec3 f0=mix(vec3(.04),base,metal), l=uKey, h=normalize(l+v); float nl=max(dot(n,l),0.), nv=max(dot(n,v),.001), nh=max(dot(n,h),0.), vh=max(dot(v,h),0.);
  float a=rough*rough, a2=a*a, dd=nh*nh*(a2-1.)+1., D=a2/(3.1416*dd*dd), k=(rough+1.)*(rough+1.)/8., G=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);
  vec3 F=f0+(1.-f0)*pow(1.-vh,5.); float s=nl>0.?lit(vW,n):0.;
  vec3 spec=D*G*F/(4.*nl*nv+.001)*.22, dif=base*(1.-metal)*(1.-F)/3.1416;
  vec3 c=(dif+min(spec,vec3(4.)))*nl*s*vec3(3.,2.92,2.8);
  vec3 sky=mix(vec3(.3,.29,.3),vec3(.68,.69,.72),n.y*.5+.5); c+=base*(1.-metal)*sky*.36*ao;
  float mat=1.-.7*ink_; c-=min(spec,vec3(4.))*nl*s*2.9*(1.-mat); vec3 rf=reflect(-v,n); vec3 Fe=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-nv,5.); c+=room(rf,rough)*Fe*ao*mix(.55+.45*s,1.,.4)*mat;
  if(uPat==3) c+=room(rf,.05)*(.012+.45*pow(1.-nv,5.))*ao*mat; // clear lacquer over the paint
  if(uLed.w>0.&&uPat!=4){ vec3 q=uLed.xyz-vW; float d=dot(q,q); c+=uHue*base*uLed.w*2.2*max(dot(n,normalize(q)),0.)/(.35+d*1.6); }
  c+=uHue*uGlow*3.2;
  if(uPat==4&&uSel.z>0.){ vec2 q=abs(vW.xz-uSel.xy)-uSel.zw-.55+.7; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.7; c+=vec3(.05,.78,.33)*(1.1*smoothstep(.16,.06,abs(d))+.16*exp(-abs(d)*1.6)); }
  o=vec4(pow(film(c*.8),vec3(1./2.2)),1.);
}`;
const FLAT_V = `#version 300 es
layout(location=0) in vec3 p; uniform mat4 uM,uVP; void main(){ gl_Position=uVP*uM*vec4(p,1.); }`;
const FLAT_F = `#version 300 es
precision mediump float; void main(){}`;
// Soft pools of light and shade that don't need geometry: the floor shadow and the glow around lit LEDs.
const GLOW_V = `#version 300 es
layout(location=0) in vec3 p; uniform mat4 uVP; uniform vec3 uAt,uX,uY; out vec2 q; void main(){ q=p.xy; gl_Position=uVP*vec4(uAt+uX*p.x+uY*p.y,1.); }`;
const GLOW_F = `#version 300 es
precision highp float; in vec2 q; uniform vec4 uC; uniform float uKind; out vec4 o;
void main(){ float a; if(uKind>.5){ vec2 d=max(abs(q)-.6,0.)/.4; float s=max(1.-length(d),0.); a=s*s*(3.-2.*s); } else { float r=length(q); a=pow(max(1.-r,0.),2.6)+.5*pow(max(1.-r*2.4,0.),2.); } o=vec4(uC.rgb*a*uC.a,uKind>.5?a*uC.a:0.); }`;

interface Buf { vao: WebGLVertexArrayObject; n: number; vbo: WebGLBuffer; ibo: WebGLBuffer }
interface Slot { p: PedalState; s: Shape; at: V3; press: number; lit: number }
export interface Hit { uid: string; part: 'knob' | 'foot' | 'body'; knob?: KnobSpot }
interface View { at: V3; yaw: number; pitch: number; dist: number }

const FOV = 0.5;
const KEY = norm([-0.42, 1, -0.28]);
const GAP = 2.7;

export class Stage {
  private gl: WebGL2RenderingContext;
  private prog!: Record<'main' | 'flat' | 'glow', { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null }>;
  private bufs = new Map<string, Buf>();
  private prints = new Map<string, WebGLTexture>();
  private shadow!: { fb: WebGLFramebuffer; tex: WebGLTexture };
  private quad!: Buf;
  private slots: Slot[] = [];
  private cables: string[] = [];
  private bounds = { w: 40, d: 18, h: 6 };
  private raf = 0;
  private last = 0;
  private want: View = { at: [0, 1, 0], yaw: 0.11, pitch: 0.96, dist: 60 };
  private cam: View = { at: [0, 1, 0], yaw: 0.11, pitch: 0.96, dist: 60 };
  private zoomed = 1;
  private focus: string | null = null;
  private selected: string | null = null;
  private vp: M4 = ident();
  private eye: V3 = [0, 0, 0];
  private size = { w: 1, h: 1, dpr: 1 };
  private key = '';
  private dead = false;
  private lost = false;
  private calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  onDraw: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private plain = false) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('3D view needs WebGL2');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onBack);
    // Lettering uses the app's own font, so draw it again once that has loaded.
    lettering().then(() => {
      if (this.dead) return;
      this.prints.forEach((t) => gl.deleteTexture(t));
      this.prints.clear();
      this.redraw();
    });
  }
  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; cancelAnimationFrame(this.raf); this.raf = 0; };
  private onBack = () => { this.lost = false; this.bufs.clear(); this.prints.clear(); this.setup(); this.key = ''; this.set(this.slots.map((x) => x.p), this.selected); };

  private setup() {
    const gl = this.gl;
    const link = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as [number, string][]) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getProgramInfoLog(p)}`);
      const at = new Map<string, WebGLUniformLocation | null>();
      return { p, u: (n: string) => (at.has(n) ? at.get(n)! : (at.set(n, gl.getUniformLocation(p, n)), at.get(n)!)) };
    };
    this.prog = { main: link(VERT, FRAG), flat: link(FLAT_V, FLAT_F), glow: link(GLOW_V, GLOW_F) };
    this.quad = this.upload({ v: new Float32Array([-1, -1, 0, 0, 0, 1, 1, -1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1, -1, 1, 0, 0, 0, 1]), i: new Uint16Array([0, 1, 2, 0, 2, 3]) });
    const N = this.plain ? 1024 : 2048, tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, N, N);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadow = { fb, tex };
  }
  private upload(m: Mesh): Buf {
    const gl = this.gl, vao = gl.createVertexArray()!, vbo = gl.createBuffer()!, ibo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.i, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, vbo, ibo, n: m.i.length };
  }
  private put(key: string, m: Mesh) {
    const old = this.bufs.get(key);
    if (old) { this.gl.deleteVertexArray(old.vao); this.gl.deleteBuffer(old.vbo); this.gl.deleteBuffer(old.ibo); }
    this.bufs.set(key, this.upload(m));
  }
  private mesh(key: string) {
    if (!this.bufs.has(key)) this.put(key, MESHES[key]());
    return this.bufs.get(key)!;
  }
  private print(key: string) {
    let t = this.prints.get(key);
    if (!t) {
      const gl = this.gl;
      t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawPrint(key));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      this.prints.set(key, t);
    }
    return t;
  }

  /** Shows this chain. Cheap to call on every knob move. */
  set(chain: PedalState[], selected: string | null) {
    this.selected = selected;
    const key = chain.map((p) => p.uid).join() + (this.size.w / this.size.h < 1);
    const old = new Map(this.slots.map((x) => [x.p.uid, x]));
    if (key !== this.key) {
      this.key = key;
      this.slots = chain.map((p) => ({ p, s: shapeOf(PEDALS[p.kind]), at: [0, 0, 0], press: 0, lit: old.get(p.uid)?.lit ?? (p.on ? 1 : 0) }));
      this.layout();
      if (this.focus && !this.slots.some((x) => x.p.uid === this.focus)) this.focus = null;
      this.aim();
    } else this.slots.forEach((x, i) => { x.p = chain[i]; });
    this.redraw();
  }
  resize(w: number, h: number, dpr: number) {
    if (!w || !h) return;
    const tall = this.size.w / this.size.h < 1;
    this.size = { w, h, dpr };
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (tall !== w / h < 1) { this.key = ''; this.set(this.slots.map((x) => x.p), this.selected); }
    this.aim();
    this.cam = { ...this.want };
    this.redraw();
  }

  /** Signal runs left to right. Long chains continue on a second row behind the first. */
  private layout() {
    const limit = this.size.w / this.size.h < 1 ? 30 : 64;
    const total = this.slots.reduce((a, x) => a + x.s.w + GAP, 0);
    const per = total / Math.max(1, Math.ceil(total / limit));
    const rows: Slot[][] = [];
    let used = Infinity;
    for (const x of this.slots) {
      if (used + (x.s.w + GAP) / 2 > per) { rows.push([]); used = 0; }
      rows[rows.length - 1].push(x);
      used += x.s.w + GAP;
    }
    const wide = Math.max(12, ...rows.map((r) => r.reduce((a, x) => a + x.s.w + GAP, -GAP)));
    const deep = rows.map((r) => Math.max(...r.map((x) => x.s.d)));
    const D = deep.reduce((a, d) => a + d + 4.2, 1.2);
    let z = D / 2 - 1.6;
    rows.forEach((r, ri) => {
      let x = -r.reduce((a, q) => a + q.s.w + GAP, -GAP) / 2;
      for (const q of r) { q.at = [x + q.s.w / 2, 0, z - q.s.d / 2]; x += q.s.w + GAP; }
      z -= deep[ri] + 4.2;
    });
    this.bounds = { w: wide + 7, d: Math.max(D + 1, 14), h: Math.max(4, ...this.slots.map((x) => x.s.tall)) };
    this.put('board', roundedBox(this.bounds.w, this.bounds.d, 1.6, 1.4, 0.35));

    // Patch cables: out of one pedal's right side, into the next one's left.
    this.cables.forEach((k) => { const b = this.bufs.get(k); if (b) { this.gl.deleteVertexArray(b.vao); this.gl.deleteBuffer(b.vbo); this.gl.deleteBuffer(b.ibo); this.bufs.delete(k); } });
    this.cables = [];
    const wire = (pts: V3[]) => { const k = `cable${this.cables.length}`; this.put(k, cable(pts, 0.3)); this.cables.push(k); };
    const W = this.bounds.w / 2, end = (q: Slot, side: 1 | -1) => add(q.at, jackAt(q.s, side).at);
    // The first bit of cable behind a plug: beside the pedal, or straight out of its back edge.
    const lead = (q: Slot, side: 1 | -1): V3[] => { const p = end(q, side), x = p[0] + side * 0.72; return q.s.back ? [[p[0], p[1], p[2] - 0.72], [p[0], p[1], p[2] - 1.7]] : [[x, p[1], p[2] - 0.4], [x + side * 0.1, p[1], p[2] - 1.6]]; };
    this.slots.forEach((q, i) => {
      const next = this.slots[i + 1], a = end(q, 1);
      if (!next) return;
      const b = end(next, -1), out = lead(q, 1), into = lead(next, -1);
      if (Math.abs(next.at[2] + next.s.d / 2 - (q.at[2] + q.s.d / 2)) < 0.1) {
        const [ax, , az] = out[1], [bx, , bz] = into[1];
        wire([...out, [(ax + bx) / 2, Math.max(a[1], b[1]) + 0.5, Math.min(az, bz) - 1], into[1], into[0]]);
      } else {
        // Down to the next row: round the right end of this one, along the gap, and in from the left.
        const lane = next.at[2] + next.s.d / 2 + 1.7, edge = next.at[0] - next.s.w / 2 - 1.2;
        const last: V3[] = next.s.back ? [[edge, 0.5, next.at[2]], [edge + 0.6, b[1] * 0.8, b[2] - 0.8], into[1], into[0]] : [[b[0] - 1.12, b[1] * 0.8, b[2] + 1.8], [b[0] - 0.72, b[1], b[2] + 0.4]];
        wire([...(q.s.back ? out : [out[0], [a[0] + 1.12, a[1] * 0.8, a[2] - 2.4] as V3]), [Math.min(W - 1.4, a[0] + 1.32), 0.45, lane + 1.6], [a[0] - 2, 0.4, lane], [b[0] + 2, 0.4, lane], [Math.max(-W + 1.4, edge), 0.45, lane - 1.2], ...last]);
      }
    });
    if (this.slots.length && !this.plain) {
      // The leads to the guitar and the amp leave the board on both sides.
      for (const [q, side, z] of [[this.slots[0], -1, 1], [this.slots[this.slots.length - 1], 1, -1]] as [Slot, 1 | -1, number][]) {
        const p = end(q, side), from: V3[] = q.s.back ? lead(q, side) : [[p[0] + side * 1.5, p[1], p[2]], [p[0] + side * 3, p[1] * 0.9, p[2] + z * 0.2]];
        wire([...from, [side * (W - 0.4), 0.6, p[2] + z], [side * (W + 1.6), -0.9, p[2] + z * 1.8], [side * (W + 12), -1.3, p[2] + z * 7]]);
      }
    }
  }

  // ---------- Camera ----------
  /** Finds the distance that just fits the board, or the pedal in focus. */
  private aim() {
    const f = this.slots.find((x) => x.p.uid === this.focus);
    const c: V3 = f ? add(f.at, [0, f.s.h * 0.55, 0]) : [0, this.plain ? this.bounds.h * 0.35 : 0.6, 0];
    const half: V3 = f ? [f.s.w / 2 + 1.6, f.s.tall / 2, f.s.d / 2 + 0.8] : this.plain ? [this.slots[0].s.w / 2 + 0.7, this.bounds.h / 2, this.slots[0].s.d / 2 + 0.5] : [this.bounds.w / 2 + 0.4, this.bounds.h / 2, this.bounds.d / 2 + 0.2];
    this.want.at = c;
    let near = 8, far = 260;
    for (let i = 0; i < 22; i++) {
      const mid = (near + far) / 2, m = this.matrix({ ...this.want, dist: mid });
      let ok = true;
      for (let k = 0; k < 8; k++) {
        const q = apply(m, add(c, [half[0] * (k & 1 ? 1 : -1), half[1] * (k & 2 ? 1 : -1), half[2] * (k & 4 ? 1 : -1)]));
        if (q[3] <= 0 || Math.abs(q[0] / q[3]) > 0.97 || Math.abs(q[1] / q[3]) > 0.95) ok = false;
      }
      if (ok) far = mid; else near = mid;
    }
    this.want.dist = far / this.zoomed;
  }
  private eyeOf(v: View): V3 {
    return add(v.at, [v.dist * Math.cos(v.pitch) * Math.sin(v.yaw), v.dist * Math.sin(v.pitch), v.dist * Math.cos(v.pitch) * Math.cos(v.yaw)]);
  }
  private matrix(v: View) {
    return times(perspective(FOV, this.size.w / this.size.h, 2, 600), lookAt(this.eyeOf(v), v.at));
  }
  orbit(dx: number, dy: number) {
    this.want.yaw = Math.max(-1.1, Math.min(1.1, this.want.yaw - dx * 0.0045));
    this.want.pitch = Math.max(0.3, Math.min(1.45, this.want.pitch + dy * 0.004));
    this.aim();
    this.redraw();
  }
  zoom(by: number) {
    this.zoomed = Math.max(0.7, Math.min(3.2, this.zoomed * by));
    this.aim();
    this.redraw();
  }
  look(uid: string | null) {
    this.focus = uid;
    this.zoomed = 1;
    this.aim();
    this.redraw();
  }
  home() {
    this.want.yaw = 0.11;
    this.want.pitch = 0.96;
    this.look(null);
  }
  get focused() { return this.focus; }

  // ---------- Pointing ----------
  private screen(p: V3) {
    const q = apply(this.vp, p);
    return { x: (q[0] / q[3] * 0.5 + 0.5) * this.size.w, y: (0.5 - (q[1] / q[3]) * 0.5) * this.size.h, k: this.size.h / (2 * Math.tan(FOV / 2) * q[3]) };
  }
  /** Where a control is on screen, with its size in pixels. */
  spot(uid: string, id: string) {
    const x = this.slots.find((q) => q.p.uid === uid), k = x?.s.knobs.find((q) => q.id === id);
    if (!x || !k) return null;
    const at = this.screen(add(x.at, spotAt(x.s, k, x.p.v[id] ?? 0.5)));
    return { x: at.x, y: at.y, r: at.k * k.r };
  }
  pick(px: number, py: number): Hit | null {
    // Which pedal is under the pointer? A ray against each enclosure, nearest first.
    const f = norm(sub(this.cam.at, this.eye)), r = norm([-f[2], 0, f[0]]), u: V3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const t = Math.tan(FOV / 2), nx = ((px / this.size.w) * 2 - 1) * t * (this.size.w / this.size.h), ny = (1 - (py / this.size.h) * 2) * t;
    const dir = norm(add(f, add(mul(r, nx), mul(u, ny))));
    let best: Slot | null = null, bt = Infinity;
    for (const x of this.slots) {
      const lo: V3 = [x.at[0] - x.s.w / 2, 0, x.at[2] - x.s.d / 2], hi: V3 = [x.at[0] + x.s.w / 2, x.s.reach, x.at[2] + x.s.d / 2];
      let a = 0, b = Infinity;
      for (let i = 0; i < 3; i++) {
        const t1 = (lo[i] - this.eye[i]) / dir[i], t2 = (hi[i] - this.eye[i]) / dir[i];
        a = Math.max(a, Math.min(t1, t2));
        b = Math.min(b, Math.max(t1, t2));
      }
      if (a <= b && a < bt) { bt = a; best = x; }
    }
    // Small controls get a slightly larger target than they look. The treadle is large, so it comes last.
    let hit: Hit | null = null, near = 1;
    for (const x of this.slots) {
      if (best && x !== best) continue;
      for (const k of x.s.knobs) {
        const s = this.spot(x.p.uid, k.id)!, rad = k.kind === 'treadle' ? s.r * 1.7 : k.kind === 'slider' ? Math.max(s.r * 1.1, 5) : Math.max(s.r * 1.25, 11);
        const dy = k.kind === 'slider' ? (py - s.y) * 0.35 : k.kind === 'treadle' ? (py - s.y) * 0.55 : py - s.y;
        const d = Math.hypot(px - s.x, dy) / rad;
        if (d < near) { near = k.kind === 'treadle' ? 0.99 : d; hit = { uid: x.p.uid, part: 'knob', knob: k }; }
      }
    }
    if (hit?.knob && hit.knob.kind !== 'treadle') return hit;
    if (best) {
      const ft = best.s.foot;
      const s = this.screen(add(best.at, [ft.x, ft.y, ft.z]));
      if (Math.hypot(px - s.x, py - s.y) < Math.max(s.k * ft.r * 1.15, 10)) return { uid: best.p.uid, part: 'foot' };
      return hit ?? { uid: best.p.uid, part: 'body' };
    }
    return hit;
  }
  press(uid: string) {
    const x = this.slots.find((q) => q.p.uid === uid);
    if (x) { x.press = 1; this.redraw(); }
  }

  // ---------- Drawing ----------
  redraw() {
    if (!this.raf && !this.dead && !this.lost) { this.last = 0; this.raf = requestAnimationFrame(this.frame); }
  }
  private frame = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    let busy = false;
    const ease = (a: number, b: number, speed: number, tiny: number) => {
      const v = this.calm ? b : a + (b - a) * (1 - Math.exp(-dt * speed));
      if (Math.abs(v - b) < tiny) return b;
      busy = true;
      return v;
    };
    this.cam.yaw = ease(this.cam.yaw, this.want.yaw, 12, 0.0005);
    this.cam.pitch = ease(this.cam.pitch, this.want.pitch, 12, 0.0005);
    this.cam.dist = ease(this.cam.dist, this.want.dist, 9, 0.02);
    this.cam.at = this.cam.at.map((v, i) => ease(v, this.want.at[i], 9, 0.005)) as V3;
    for (const x of this.slots) {
      x.press = ease(x.press, 0, 11, 0.01);
      x.lit = ease(x.lit, x.p.on ? 1 : 0, 16, 0.01);
    }
    this.draw();
    this.onDraw();
    if (busy) { this.raf = requestAnimationFrame(this.frame); this.last = now; }
  };
  draw() {
    const gl = this.gl, { main, flat, glow } = this.prog;
    this.vp = this.matrix(this.cam);
    this.eye = this.eyeOf(this.cam);
    const BOARD: Look = { color: [0.012, 0.012, 0.0135], metal: 0, rough: 0.95, pattern: 4 }, WIRE: Look = { color: [0.016, 0.016, 0.018], metal: 0, rough: 0.45 }, PLUG: Look = { color: [0.55, 0.56, 0.58], metal: 1, rough: 0.28 };
    const all: { part: Part; at: M4; slot?: Slot }[] = [];
    if (!this.plain) all.push({ part: { mesh: 'board', look: BOARD, at: ident() }, at: move(0, -1.6, 0) });
    this.slots.forEach((slot) => {
      partsOf(slot.p, slot.press, slot.lit).forEach((part) => all.push({ part, at: times(move(...slot.at), part.at), slot }));
      if (this.plain) return;
      for (const side of [1, -1] as const) {
        const j = jackAt(slot.s, side), a = times(move(...add(slot.at, j.at)), facing(j.dir));
        all.push({ part: { mesh: 'plug', look: PLUG, at: a }, at: a });
      }
    });
    this.cables.forEach((k) => all.push({ part: { mesh: k, look: WIRE, at: ident() }, at: ident() }));

    // 1. What the main light can see, for the shadows.
    const R = Math.hypot(this.bounds.w, this.bounds.d) / 2 + 2, c: V3 = [0, 0, 0];
    const lvp = times(ortho(-R, R, -R, R, 1, R * 4), lookAt(add(c, mul(KEY, R * 2)), c, [0, 0, -1]));
    const N = this.plain ? 1024 : 2048;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fb);
    gl.viewport(0, 0, N, N);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(flat.p);
    gl.uniformMatrix4fv(flat.u('uVP'), false, lvp);
    for (const { part, at } of all) {
      const b = this.mesh(part.mesh);
      gl.uniformMatrix4fv(flat.u('uM'), false, at);
      gl.bindVertexArray(b.vao);
      gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_SHORT, 0);
    }

    // 2. The picture.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const pool = (at: V3, x: V3, y: V3, col: number[], kind: number) => {
      gl.useProgram(glow.p);
      gl.uniformMatrix4fv(glow.u('uVP'), false, this.vp);
      gl.uniform3fv(glow.u('uAt'), at); gl.uniform3fv(glow.u('uX'), x); gl.uniform3fv(glow.u('uY'), y);
      gl.uniform4fv(glow.u('uC'), col); gl.uniform1f(glow.u('uKind'), kind);
      gl.bindVertexArray(this.quad.vao);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(true); gl.disable(gl.BLEND);
    };
    if (this.plain) pool([0.3, 0, 0.4], [this.slots[0].s.w * 0.8, 0, 0], [0, 0, this.slots[0].s.d * 0.7], [0, 0, 0, 0.42], 1);
    else pool([1, -1.62, 1.6], [this.bounds.w / 2 + 4.5, 0, 0], [0, 0, this.bounds.d / 2 + 4.5], [0, 0, 0, 0.42], 1);

    gl.useProgram(main.p);
    gl.uniformMatrix4fv(main.u('uVP'), false, this.vp);
    gl.uniformMatrix4fv(main.u('uLVP'), false, lvp);
    gl.uniform3fv(main.u('uEye'), this.eye);
    gl.uniform3fv(main.u('uKey'), KEY);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    gl.uniform1i(main.u('uShadow'), 1);
    gl.uniform1i(main.u('uPrint'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null); // the shadow map can still be here on the first frame, and mixing the two is an error
    const near = this.slots.slice(0, 20);
    gl.uniform1i(main.u('uN'), near.length);
    if (near.length) gl.uniform4fv(main.u('uBox'), new Float32Array(near.flatMap((x) => [x.at[0], x.at[2], x.s.w / 2, x.s.d / 2])));
    const chosen = this.plain ? null : this.slots.find((x) => x.p.uid === this.selected);
    gl.uniform4f(main.u('uSel'), chosen?.at[0] ?? 0, chosen?.at[2] ?? 0, chosen ? chosen.s.w / 2 : 0, chosen ? chosen.s.d / 2 : 0);
    for (const { part, at, slot } of all) {
      const b = this.mesh(part.mesh), l = part.look;
      gl.uniformMatrix4fv(main.u('uM'), false, at);
      gl.uniform3fv(main.u('uColor'), l.color);
      gl.uniform1f(main.u('uMetal'), l.metal);
      gl.uniform1f(main.u('uRough'), l.rough);
      gl.uniform1f(main.u('uGlow'), l.glow ?? 0);
      gl.uniform1i(main.u('uPat'), l.pattern ?? 0);
      gl.uniform1f(main.u('uBump'), l.bump ?? 0.5);
      gl.uniform4f(main.u('uRect'), part.size?.[0] ?? 1, part.size?.[1] ?? 1, part.print ? 1 : 0, 0);
      if (part.print) gl.bindTexture(gl.TEXTURE_2D, this.print(part.print));
      gl.uniform3fv(main.u('uHue'), slot?.s.hue ?? [1, 0.1, 0.05]);
      const led = slot && slot.lit > 0.01 ? add(slot.at, ledAt(slot.s)) : null;
      gl.uniform4f(main.u('uLed'), led?.[0] ?? 0, led?.[1] ?? 0, led?.[2] ?? 0, slot?.lit && led ? slot.lit : 0);
      gl.bindVertexArray(b.vao);
      gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_SHORT, 0);
    }
    const f = norm(sub(this.eye, this.cam.at)), rx = norm([f[2], 0, -f[0]]), uy: V3 = [f[1] * rx[2] - f[2] * rx[1], f[2] * rx[0] - f[0] * rx[2], f[0] * rx[1] - f[1] * rx[0]];
    for (const x of this.slots) if (x.lit > 0.01) pool(add(add(x.at, ledAt(x.s)), mul(f, 0.3)), mul(rx, 1.7), mul(uy, 1.7), [...x.s.hue, 0.6 * x.lit], 0);
    gl.bindVertexArray(null);
  }
  end() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onBack);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Small pictures of every pedal, for lists. Made once, in a hidden canvas. */
let shots: Promise<Record<string, string>> | null = null;
export function pedalPictures(): Promise<Record<string, string>> {
  return (shots ??= (async () => {
    await lettering();
    const c = document.createElement('canvas'), out: Record<string, string> = {}, W = 132, H = 168;
    const st = new Stage(c, true);
    for (const kind of Object.keys(PEDALS) as Kind[]) {
      const v = Object.fromEntries(PEDALS[kind].knobs.map((k) => [k.id, k.def]));
      st.set([{ uid: kind, kind, on: true, v }], null);
      st.resize(W, H, 2);
      st.draw();
      const flat = document.createElement('canvas'); // copied straight away: the 3D canvas clears itself
      flat.width = W * 2;
      flat.height = H * 2;
      flat.getContext('2d')!.drawImage(c, 0, 0);
      out[kind] = flat.toDataURL('image/webp', 0.9);
      await new Promise((r) => setTimeout(r)); // lets the page breathe between pedals
    }
    st.end();
    return out;
  })().catch(() => ({})));
}
