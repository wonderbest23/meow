/*
 * 블랙홀 — 그림 파일 없이 조각 셰이더 하나로 그린다. 빛이 휘는 길을 한 걸음씩 따라가며(슈바르츠실트) 원반과 별을 만난다.
 * 값(자리 · 각도 · 빠르기)은 lib/landing/hero-swipe.ts, 부르는 쪽은 hero-swipe.tsx. 그릴 수 없는 기기에서는 null — 부르는 쪽이 정지 그림을 보인다.
 */
const STEPS = 72;
const FRAGMENT = `
precision highp float;
uniform vec2 uRes, uC;
uniform float uUnit, uT, uF, uInc, uRoll, uYaw, uFlare, uShock, uShockA, uLift, uDim;

float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float noise(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z);
}
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }

/* 별 — 방향마다 칸 하나, 칸마다 많아야 하나 */
vec3 stars(vec3 d, float n, float keep){
  vec3 q=d*n, id=floor(q), r=h33(id);
  if(r.x>keep) return vec3(0.);
  vec3 o=(r.yzx-.5)*.5+.5;
  float l=length(fract(q)-o), m=fract(r.z*17.3);
  float b=exp(-l*l*90.)*(.25+1.9*m*m*m*m);
  return b*mix(vec3(1.,.82,.66),vec3(.74,.85,1.),fract(r.y*9.7));
}
vec3 sky(vec3 d, vec3 ahead){
  float n=noise(d*2.6+4.)*.6+noise(d*6.1)*.28+noise(d*13.)*.12;
  vec3 c=vec3(.020,.019,.026)+vec3(.075,.052,.040)*smoothstep(.42,.86,n);
  /* 바로 뒤에 있는 별은 온 둘레로 번져 실금 같은 원이 된다 — 그 자리만 비운다 */
  return c+(stars(d,46.,.10)*1.5+stars(d.yzx,88.,.085)*.7)*smoothstep(.0004,.006,1.-dot(d,ahead));
}
/* 원반 — 안쪽은 흰빛, 바깥은 호박빛. 두 벌의 결을 번갈아 흘려 감기지 않게 */
float grain(vec3 h, float R, float ph){
  float a=ph*2.6*pow(3./R,1.5);
  vec2 q=rot(a)*h.xz/R;
  return noise(vec3(q*3.1,R*5.5))*.5+noise(vec3(q*6.,R*13.))*.32+noise(vec3(q*9.,R*29.))*.18;
}
vec4 disk(vec3 h, vec3 v){
  float R=length(h.xz);
  float edge=smoothstep(2.25,2.9,R)*(1.-smoothstep(5.2,8.6,R));
  if(edge<=0.) return vec4(0.);
  float a=fract(uT*.085), b=fract(a+.5);
  float g=mix(grain(h,R,a*6.),grain(h,R,b*6.+2.),abs(a*2.-1.));
  float heat=pow(2.7/R,2.1);
  vec3 along=normalize(vec3(-h.z,0.,h.x));
  float beam=1.+.42*dot(along,-normalize(v));
  vec3 col=mix(vec3(.95,.36,.10),vec3(1.,.72,.42),smoothstep(.10,.34,heat));
  col=mix(col,vec3(.92,.96,1.),smoothstep(.28,.80,heat));
  float lum=heat*(.35+1.5*g*g*1.7)*beam*beam*beam;
  return vec4(col*lum*3.1, edge*clamp(.35+g*.9,0.,1.)*(1.-smoothstep(3.2,8.8,R)));
}
void main(){
  vec2 p=(gl_FragCoord.xy*2.-uRes)/uUnit;
  /* 충격파 — 고리가 지나가는 자리에서만 공간이 밀린다 */
  vec2 sd=p-uC-vec2(0.,uLift); float sl=length(sd)+1e-4, sw=(sl-uShock)/.15;
  float ring=exp(-sw*sw)*uShockA;
  p-=sd/sl*ring*.20;
  /* 고무판 — 블랙홀을 밀어 올리면 둘레만 따라 늘어난다 */
  vec2 d=p-uC-vec2(0.,uLift);
  float s2=max(.9,uLift*uLift*1.9);
  p.y-=uLift*exp(-dot(d,d)/s2);
  p-=uC;
  p=rot(uRoll)*p;
  vec3 rd=normalize(vec3(p,-uF)), ro=vec3(0.,0.,12.);
  rd.yz=rot(uInc)*rd.yz; ro.yz=rot(uInc)*ro.yz;
  rd.xz=rot(uYaw)*rd.xz; ro.xz=rot(uYaw)*ro.xz;

  vec3 pos=ro, vel=rd, L=cross(pos,vel); float h2=dot(L,L);
  vec3 col=vec3(0.); float a=0., halo=0.; bool eaten=false;
  for(int i=0;i<${STEPS};i++){
    float r2=dot(pos,pos), r=sqrt(r2);
    if(r<1.02){ eaten=true; break; }
    if(r>12.6&&dot(pos,vel)>0.) break;
    float dt=clamp(r*.115,.05,1.3);
    vel-=1.5*h2*pos/(r2*r2*r)*dt;
    vec3 np=pos+vel*dt;
    if(pos.y*np.y<0.){
      vec4 k=disk(mix(pos,np,pos.y/(pos.y-np.y)),vel);
      col+=(1.-a)*k.a*k.rgb; a+=(1.-a)*k.a;
      if(a>.985) break;
    }
    float R=length(np.xz);
    halo+=(1.-a)*dt*exp(-abs(np.y)*3.4)*smoothstep(1.6,3.,R)*exp(-R*.62);
    pos=np;
  }
  if(!eaten) col+=(1.-a)*sky(normalize(vel),normalize(-ro));
  col+=halo*vec3(.80,.66,.58)*(.55+1.1*uFlare);
  col*=1.+uFlare*1.5;
  float gl=exp(-dot(p,p)*3.2);
  col+=vec3(.95,.93,1.)*gl*uFlare*uFlare*.85;
  col+=ring*(vec3(.16,.17,.2)+col*1.1);
  col=max(col*uDim,0.);
  col=pow(1.-exp(-col*1.25),vec3(.92));
  col+=(h13(vec3(gl_FragCoord.xy,fract(uT)*91.))-.5)/160.;
  gl_FragColor=vec4(col,1.);
}`;
const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

export type SkyView = { /** 블랙홀 가운데(unit 의 반 = 1, 화면 가운데 0 · 위가 +) */ cy: number; unit: number; t: number; f: number; inc: number; roll: number; yaw: number; flare: number; shock: number; shockA: number; lift: number; dim: number };
export type Sky = {
  /** 셰이더가 다 지어졌나 — 기다리는 동안 화면을 붙들지 않는다 */
  ready(): "wait" | "ok" | "bad";
  size(width: number, height: number): void;
  draw(view: SkyView): void;
};
/** 셰이더를 뒤에서 짓는 기기(KHR_parallel_shader_compile)에서 다 됐는지 묻는 이름 */
const COMPLETION_STATUS = 0x91b1;

export function createSky(canvas: HTMLCanvasElement): Sky | null {
  let gl: WebGLRenderingContext | null = null;
  try { gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true }); } catch { gl = null; }
  if (!gl) return null;
  const g = gl;
  if (!((g.getShaderPrecisionFormat(g.FRAGMENT_SHADER, g.HIGH_FLOAT)?.precision ?? 0) >= 23)) return null;
  const background = g.getExtension("KHR_parallel_shader_compile") !== null;
  const shader = (type: number, source: string) => { const s = g.createShader(type); if (s) { g.shaderSource(s, source); g.compileShader(s); } return s; };
  const vertex = shader(g.VERTEX_SHADER, VERTEX), fragment = shader(g.FRAGMENT_SHADER, FRAGMENT), program = g.createProgram();
  if (!vertex || !fragment || !program) return null;
  g.attachShader(program, vertex); g.attachShader(program, fragment); g.linkProgram(program);

  const at: Record<string, WebGLUniformLocation | null> = {};
  let state: "wait" | "ok" | "bad" = "wait";
  const finish = () => {
    if (!g.getProgramParameter(program, g.LINK_STATUS)) { state = "bad"; return; }
    g.useProgram(program);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const a = g.getAttribLocation(program, "a");
    g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
    for (const name of ["uRes", "uC", "uUnit", "uT", "uF", "uInc", "uRoll", "uYaw", "uFlare", "uShock", "uShockA", "uLift", "uDim"]) at[name] = g.getUniformLocation(program, name);
    state = "ok";
  };
  return {
    ready() {
      if (state === "wait" && (!background || g.getProgramParameter(program, COMPLETION_STATUS))) finish();
      return state;
    },
    size(width, height) { if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } },
    draw(view) {
      g.viewport(0, 0, canvas.width, canvas.height);
      g.uniform2f(at.uRes, canvas.width, canvas.height);
      g.uniform2f(at.uC, 0, view.cy);
      for (const [name, value] of [["uUnit", view.unit], ["uT", view.t], ["uF", view.f], ["uInc", view.inc], ["uRoll", view.roll], ["uYaw", view.yaw], ["uFlare", view.flare], ["uShock", view.shock], ["uShockA", view.shockA], ["uLift", view.lift], ["uDim", view.dim]] as const) g.uniform1f(at[name], value);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
  };
}
