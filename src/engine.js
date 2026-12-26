// Motor: guarda o carro e "assa" as camadas direto no UV, usando a placa de video.
import * as THREE from "three";

const V = (a) => new THREE.Vector3().fromArray(a);
export const BLENDS = {
  normal: "Normal", multiply: "Multiplicar", screen: "Divisão (Screen)", overlay: "Sobrepor", "soft light": "Luz suave",
  "linear dodge": "Adicionar", darken: "Escurecer", lighten: "Clarear", difference: "Diferença", color: "Cor",
};
const BLEND_ID = Object.fromEntries(Object.keys(BLENDS).map((k, i) => [k, i]));

const UV_VERT = `
attribute float aPart; varying vec3 vP; varying vec3 vN; varying vec2 vT; varying float vPart;
void main(){ vP=position; vN=normal; vT=uv; vPart=aPart; gl_Position=vec4(uv*2.-1.,0.,1.); }`;
const QUAD_VERT = `varying vec2 vT; void main(){ vT=uv; gl_Position=vec4(position.xy,0.,1.); }`;

// kind: 0 projetado no carro, 1 encaixado no UV, 2 preenchimento, 3 pintura
const BAKE_FRAG = `
precision highp float;
varying vec3 vP; varying vec3 vN; varying vec2 vT; varying float vPart;
uniform int kind; uniform sampler2D img, buf, mask, stroke, parts; uniform float nParts;
uniform vec3 o, r, u, n; uniform vec2 wh; uniform float wrap, depth, cosLim, opacity, flip, flipY, mir, center;
uniform vec4 adj, crop; uniform vec3 c1, c2, gdir; uniform vec2 grange; uniform float grad;
uniform int strokeOn; uniform vec4 strokeCol; uniform float hasMask;
vec3 hue(vec3 c,float a){ const vec3 k=vec3(.57735); float s=sin(a),q=cos(a); return c*q+cross(k,c)*s+k*dot(k,c)*(1.-q); }
void main(){
  if(texture2D(parts,vec2((vPart+.5)/nParts,.5)).r<.5) discard;
  vec4 col;
  if(kind==0||kind==1){
    vec3 p=vP, nn=normalize(vN);
    if(kind==1){ p=vec3(vT,0.); }
    else if(mir>.5){ p.x=2.*center-p.x; nn.x=-nn.x; }
    vec3 d=p-o; vec2 st=vec2(dot(d,r),dot(d,u));
    // Desdobra a superficie como um adesivo: anda pelo plano da arte ate a quina
    // e continua pela outra face, entao a arte dobra sem esticar.
    if(kind==0&&wrap>0.){ vec2 m=vec2(dot(nn,r),dot(nn,u)); float s=length(m);
      if(s>.001){ m/=s; float x=dot(st,m), z=dot(d,n);
        float k=clamp(x+z*dot(nn,n)/s,min(x,0.),max(x,0.));
        float len=abs(k)+length(vec2(x-k,z));
        st+=m*((x<0.?-len:len)-x)*wrap*smoothstep(.08,.3,s); } }
    st/=wh;
    if(kind==0){ if(abs(dot(d,n))>depth||dot(nn,n)<cosLim) discard; }
    vec2 fw=clamp(fwidth(st),1e-6,.004), e=clamp((.5-abs(st))/fw+.5,0.,1.);
    if(e.x*e.y<=0.) discard;
    st+=.5; if(flip>.5) st.x=1.-st.x; if(flipY>.5) st.y=1.-st.y;
    col=texture2D(img,crop.xy+st*crop.zw,-.6)*e.x*e.y;
  } else if(kind==2){
    float t=clamp((dot(vP,gdir)-grange.x)/max(grange.y-grange.x,1e-5),0.,1.);
    col=vec4(mix(c1,c2,grad*t),1.);
  } else col=texture2D(buf,vT);
  float s=texture2D(stroke,vT).a*strokeCol.a;
  if(strokeOn==1) col=vec4(strokeCol.rgb*s,s)+col*(1.-s);
  if(strokeOn==2) col*=1.-s;
  float m=hasMask>.5?texture2D(mask,vT).a:0.;
  if(strokeOn==3) m=m+s*(1.-m);
  if(strokeOn==4) m*=1.-s;
  col*=(1.-m)*opacity;
  if(col.a<=.0005) discard;
  vec3 c=col.rgb/col.a;
  if(adj!=vec4(0.)){
    c=hue(c,adj.x); float l=dot(c,vec3(.299,.587,.114));
    c=mix(vec3(l),c,1.+adj.y); c=(c-.5)*(1.+adj.w)+.5+adj.z*.5; c=clamp(c,0.,1.);
  }
  gl_FragColor=vec4(c*col.a,col.a);
}`;
const BLEND_FRAG = `
precision highp float; varying vec2 vT; uniform sampler2D a,b; uniform int mode;
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
vec3 setLum(vec3 c,float l){ c+=l-lum(c); float L=lum(c),mn=min(c.r,min(c.g,c.b)),mx=max(c.r,max(c.g,c.b));
  if(mn<0.)c=L+(c-L)*L/(L-mn); if(mx>1.)c=L+(c-L)*(1.-L)/(mx-L); return c; }
vec3 f(vec3 x,vec3 y){
  if(mode==1)return x*y; if(mode==2)return x+y-x*y;
  if(mode==3)return mix(2.*x*y,1.-2.*(1.-x)*(1.-y),step(.5,x));
  if(mode==4)return mix(x-(1.-2.*y)*x*(1.-x), x+(2.*y-1.)*(mix(((16.*x-12.)*x+4.)*x,sqrt(x),step(.25,x))-x), step(.5,y));
  if(mode==5)return min(x+y,1.); if(mode==6)return min(x,y); if(mode==7)return max(x,y); if(mode==8)return abs(x-y);
  if(mode==9)return setLum(y,lum(x)); return y; }
void main(){ vec4 A=texture2D(a,vT),B=texture2D(b,vT);
  if(B.a<=0.){gl_FragColor=A;return;}
  vec3 x=A.a>0.?A.rgb/A.a:vec3(0.), y=B.rgb/B.a;
  vec3 c=mode==0?y:mix(y,clamp(f(x,y),0.,1.),A.a);
  gl_FragColor=vec4(A.rgb*(1.-B.a)+c*B.a, A.a+B.a*(1.-A.a)); }`;
// Estica a cor alem da borda de cada ilha, senao aparece uma linha na emenda.
const PAD_FRAG = `
precision highp float; varying vec2 vT; uniform sampler2D a,cov; uniform float px;
void main(){
  if(texture2D(cov,vT).r>.5){gl_FragColor=texture2D(a,vT);return;}
  for(int i=1;i<=8;i++){ for(int k=0;k<8;k++){
    float t=float(k)*.7853982; vec2 q=vT+floor(vec2(cos(t),sin(t))*float(i)+.5)*px;
    if(texture2D(cov,q).r>.5){gl_FragColor=texture2D(a,q);return;} } }
  gl_FragColor=vec4(0.); }`;
const STAMP_FRAG = `
precision highp float; varying vec3 vP; varying vec3 vN; varying vec2 vT; varying float vPart;
uniform vec3 A,B,N; uniform float rad,hard,mir,center; uniform sampler2D parts; uniform float nParts;
void main(){ if(texture2D(parts,vec2((vPart+.5)/nParts,.5)).r<.5) discard;
  vec3 p=vP,nn=normalize(vN); if(mir>.5){p.x=2.*center-p.x;nn.x=-nn.x;}
  if(dot(nn,N)<-.1) discard;
  vec3 ab=B-A; float t=clamp(dot(p-A,ab)/max(dot(ab,ab),1e-9),0.,1.);
  float d=length(p-A-ab*t)/rad, e=max(fwidth(d),.002);
  float a=1.-smoothstep(min(hard,1.-e),1.,d); if(a<=0.) discard; gl_FragColor=vec4(a); }`;

export class Engine {
  constructor(renderer) {
    this.r = renderer;
    this.scene = new THREE.Scene();
    this.sets = new Map();
    this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.blank.needsUpdate = true;
    const mk = (vs, fs, uniforms, extra) => new THREE.ShaderMaterial({
      vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.NoBlending, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])), ...extra,
    });
    const v3 = () => new THREE.Vector3(), b = this.blank;
    this.bake = mk(UV_VERT, BAKE_FRAG, {
      kind: 0, img: b, buf: b, mask: b, stroke: b, parts: b, nParts: 1, o: v3(), r: v3(), u: v3(), n: v3(), wh: new THREE.Vector2(1, 1),
      wrap: 0, depth: 1, cosLim: 0, opacity: 1, flip: 0, flipY: 0, mir: 0, center: 0, adj: new THREE.Vector4(), crop: new THREE.Vector4(0, 0, 1, 1), c1: v3(), c2: v3(), gdir: v3(),
      grange: new THREE.Vector2(), grad: 0, strokeOn: 0, strokeCol: new THREE.Vector4(), hasMask: 0,
    });
    this.blend = mk(QUAD_VERT, BLEND_FRAG, { a: b, b, mode: 0 });
    this.pad = mk(QUAD_VERT, PAD_FRAG, { a: b, cov: b, px: 0 });
    this.white = mk(UV_VERT, "void main(){gl_FragColor=vec4(1.);}", {});
    this.stamp = mk(UV_VERT, STAMP_FRAG, { A: v3(), B: v3(), N: v3(), rad: 1, hard: 0.5, mir: 0, center: 0, parts: b, nParts: 1 }, {
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.merge = mk(QUAD_VERT, `precision highp float; varying vec2 vT; uniform sampler2D a,s; uniform vec4 c; uniform int mode;
      void main(){ vec4 A=texture2D(a,vT); float k=texture2D(s,vT).a*c.a;
        if(mode==1)gl_FragColor=vec4(c.rgb*k,k)+A*(1.-k); else if(mode==3)gl_FragColor=vec4(k+A.a*(1.-k)); else gl_FragColor=A*(1.-k); }`,
      { a: b, s: b, c: new THREE.Vector4(), mode: 1 });
  }

  rt(size, mip = false) {
    const t = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: mip,
      minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
      anisotropy: mip ? 8 : 1,
    });
    return t;
  }

  setCar(geometry, parts, box) {
    if (this.mesh) this.scene.remove(this.mesh);
    this.mesh = new THREE.Mesh(geometry, this.bake);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.parts = parts;
    this.box = box;
    this.center = 0; // o modelo ja vem centralizado
    this.partTex?.forEach((t) => t.dispose());
    this.partTex = new Map();
    for (const s of this.sets.values()) this.freeSet(s);
    this.sets.clear(); this.set = null;
  }

  partsTexture(sel) {
    const key = sel ? sel.join("|") : "*";
    if (!this.partTex.has(key)) {
      const d = new Uint8Array(this.parts.length * 4);
      this.parts.forEach((p, i) => { if (!sel || sel.includes(p.name)) d.fill(255, i * 4, i * 4 + 4); });
      const t = new THREE.DataTexture(d, this.parts.length, 1);
      t.needsUpdate = true;
      this.partTex.set(key, t);
    }
    return this.partTex.get(key);
  }

  pass(scene, mat, target, clear) {
    const r = this.r;
    r.setRenderTarget(target);
    r.autoClear = false;
    if (clear) { r.setClearColor(0, 0); r.clear(true, false, false); }
    if (scene === this.scene) this.mesh.material = mat; else this.quad.material = mat;
    r.render(scene, this.cam);
    r.setRenderTarget(null);
  }

  makeSet(size) {
    const s = { size, layer: this.rt(size), a: this.rt(size), b: this.rt(size), cov: this.rt(size), out: this.rt(size, true) };
    this.pass(this.scene, this.white, s.cov, true);
    return s;
  }
  setOf(size) {
    for (const [k, s] of this.sets) if (k !== size && k > 2048 && size > 2048) { this.freeSet(s); this.sets.delete(k); }
    if (!this.sets.has(size)) this.sets.set(size, this.makeSet(size));
    return this.sets.get(size);
  }
  freeSet(s) { for (const k of ["layer", "a", "b", "cov", "out"]) s[k].dispose(); }

  bakeLayer(l, rt, target, stroke, opacity = l.opacity) {
    const U = this.bake.uniforms, set = (k, v) => { U[k].value = v; };
    const kind = l.type === "paint" ? 3 : l.type === "fill" ? 2 : l.space === "uv" ? 1 : 0;
    set("kind", kind); set("opacity", opacity);
    set("parts", this.partsTexture(l.parts)); set("nParts", this.parts.length);
    const a = l.adj; U.adj.value.set(a.hue * Math.PI / 180, a.sat, a.bri, a.con);
    set("img", rt.tex || this.blank); U.crop.value.set(...(rt.crop || [0, 0, 1, 1])); set("buf", rt.paint?.texture || this.blank);
    set("mask", rt.mask?.texture || this.blank); set("hasMask", rt.mask ? 1 : 0);
    set("strokeOn", stroke ? stroke.mode : 0);
    if (stroke) { set("stroke", stroke.rt.texture); U.strokeCol.value.set(...stroke.color, stroke.opacity); }
    set("mir", 0); set("center", this.center);
    set("flip", l.flipX ? 1 : 0); set("flipY", l.flipY ? 1 : 0);
    if (kind < 2) {
      const f = frameOf(l);
      U.o.value.copy(f.o); U.r.value.copy(f.r); U.u.value.copy(f.u); U.n.value.crossVectors(f.r, f.u);
      U.wh.value.set(f.w, f.h);
      const wrap = l.wrap || 0;
      set("wrap", wrap); set("depth", l.depth); set("cosLim", Math.cos(Math.min(150, l.angle + wrap * 45) * Math.PI / 180));
    }
    if (kind === 2) {
      U.c1.value.fromArray(hex(l.color)); U.c2.value.fromArray(hex(l.color2)); set("grad", l.gradient ? 1 : 0);
      const ax = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[l.axis], i = "xyz".indexOf(l.axis);
      U.gdir.value.fromArray(ax);
      const lo = this.box.min.getComponent(i), hi = this.box.max.getComponent(i), m = (lo + hi) / 2, h = (hi - lo) / 2 * l.soft;
      const c = m + l.shift * (hi - lo) / 2;
      U.grange.value.set(c - h, c + h);
    }
    this.pass(this.scene, this.bake, target, true);
    if (kind === 0 && l.mirror) {
      set("mir", 1);
      if (l.mirror === 2) set("flip", l.flipX ? 0 : 1);
      this.pass(this.scene, this.bake, target, false);
    }
  }

  stack(set, layers, rtOf, stroke) {
    this.pass(this.quadScene, this.blend, set.a, true); // limpa
    this.r.setRenderTarget(set.a); this.r.setClearColor(0, 0); this.r.clear(); this.r.setRenderTarget(null);
    for (const l of layers) {
      if (!l.visible || l.opacity <= 0) continue;
      this.bakeLayer(l, rtOf(l), set.layer, stroke && stroke.id === l.id ? stroke : null);
      const U = this.blend.uniforms;
      U.a.value = set.a.texture; U.b.value = set.layer.texture; U.mode.value = BLEND_ID[l.blend] || 0;
      this.pass(this.quadScene, this.blend, set.b, false);
      [set.a, set.b] = [set.b, set.a];
    }
    this.padPass(set, set.a);
  }
  padPass(set, from) {
    const U = this.pad.uniforms;
    U.a.value = from.texture; U.cov.value = set.cov.texture; U.px.value = 1 / set.size;
    this.pass(this.quadScene, this.pad, set.out, false);
  }

  stampStroke(target, A, B, N, rad, hard, mirror, sel) {
    const U = this.stamp.uniforms;
    U.A.value.copy(A); U.B.value.copy(B); U.N.value.copy(N); U.rad.value = rad; U.hard.value = hard; U.mir.value = 0;
    U.center.value = this.center; U.parts.value = this.partsTexture(sel); U.nParts.value = this.parts.length;
    this.pass(this.scene, this.stamp, target, false);
    if (mirror) { U.mir.value = 1; this.pass(this.scene, this.stamp, target, false); }
  }
  clear(target) { this.r.setRenderTarget(target); this.r.setClearColor(0, 0); this.r.clear(); this.r.setRenderTarget(null); }
  mergeStroke(old, stroke) {
    const out = this.rt(stroke.rt.width), U = this.merge.uniforms;
    U.a.value = old ? old.texture : this.blank; U.s.value = stroke.rt.texture;
    U.c.value.set(...stroke.color, stroke.opacity); U.mode.value = stroke.mode;
    this.pass(this.quadScene, this.merge, out, true);
    return out;
  }

  // RGBA normal (nao pre-multiplicado), linha de cima primeiro
  async read(rt, sync) {
    const s = rt.width, buf = new Uint8Array(s * s * 4);
    if (sync) this.r.readRenderTargetPixels(rt, 0, 0, s, s, buf);
    else await this.r.readRenderTargetPixelsAsync(rt, 0, 0, s, s, buf);
    const out = new Uint8ClampedArray(s * s * 4);
    for (let y = 0; y < s; y++) {
      let i = (s - 1 - y) * s * 4, j = y * s * 4;
      for (let x = 0; x < s; x++, i += 4, j += 4) {
        const a = buf[i + 3];
        if (!a) continue;
        const k = 255 / a;
        out[j] = buf[i] * k; out[j + 1] = buf[i + 1] * k; out[j + 2] = buf[i + 2] * k; out[j + 3] = a;
      }
    }
    return new ImageData(out, s, s);
  }
  fromCanvas(canvas, size) {
    const t = texture(canvas), out = this.rt(size), U = this.blend.uniforms;
    U.a.value = this.blank; U.b.value = t; U.mode.value = 0;
    this.pass(this.quadScene, this.blend, out, true);
    t.dispose();
    return out;
  }
}

export function texture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.premultiplyAlpha = true;
  t.anisotropy = 16;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// Moldura da camada, igual nos dois encaixes: centro, direita, cima, largura, altura
export function frameOf(l) {
  if (l.space === "uv") {
    const f = l.uv, c = Math.cos(f.rot), s = Math.sin(f.rot);
    return { o: new THREE.Vector3(f.x, f.y, 0), r: new THREE.Vector3(c, s, 0), u: new THREE.Vector3(-s, c, 0), w: f.w, h: f.h };
  }
  return { o: V(l.o), r: V(l.r), u: V(l.u), w: l.w, h: l.h };
}
export function setFrame(l, f) {
  if (l.space === "uv") Object.assign(l.uv, { x: f.o.x, y: f.o.y, w: f.w, h: f.h, rot: Math.atan2(f.r.y, f.r.x) });
  else Object.assign(l, { o: f.o.toArray(), r: f.r.toArray(), u: f.u.toArray(), w: f.w, h: f.h });
}
