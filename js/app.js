/* =====================================================================
   BABY · 星河心动  —  3D particle confession (pure WebGL 1.0, no libraries)
   Single-file build: all code lives in this script.
   ===================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ utils */
  var TAU = Math.PI * 2;
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function gauss() { var u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
  function hsv(h, s, v) {
    h = ((h % 1) + 1) % 1;
    var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    switch (i % 6) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  }
  function $(id) { return document.getElementById(id); }
  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search || '');
    return m ? decodeURIComponent(m[1]) : null;
  }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  /* ------------------------------------------------------------------ quality */
  function pickQuality() {
    var q = qs('q');
    if (q === 'low' || q === 'mid' || q === 'high') return q;
    var ua = navigator.userAgent || '';
    var mem = navigator.deviceMemory || 0;
    var cores = navigator.hardwareConcurrency || 4;
    var mobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);
    if (!mobile) return 'high';
    if (mem && mem >= 6 && cores >= 8) return 'high';
    if (mem && mem <= 2) return 'low';
    if (cores <= 4) return 'low';
    return 'mid';
  }
  var QUALITY_NAME = pickQuality();
  var QUALITY = {
    high: { main: 12000, stars: 1300, dust: 1400, rings: 2400, fireworks: 3400, core: 700, dpr: 2.0, trail: true, trailScale: 1.0, fade: 0.72 },
    mid: { main: 6000, stars: 850, dust: 800, rings: 1500, fireworks: 1900, core: 450, dpr: 1.6, trail: true, trailScale: 0.78, fade: 0.68 },
    low: { main: 2600, stars: 450, dust: 350, rings: 750, fireworks: 900, core: 240, dpr: 1.0, trail: false, trailScale: 1.0, fade: 0.6 }
  };
  var Q = QUALITY[QUALITY_NAME];
  var state = {
    quality: QUALITY_NAME,
    started: false, startTime: 0, animTime: 0, paused: false, ready: false,
    yawUser: 0, pitchUser: 0, zoom: 1,
    attract: { active: false, x: 0, y: 0, amt: 0, target: { x: 0, y: 0, z: 0 } },
    kick: 0, textBurst: 0, musicOn: false, tapCount: 0,
    lines: { ln1: false, ln2: false, ln3: false, ln4: false, final: false, hints: false, cover: true },
    fps: 60, ctxLost: false,
    trail: Q.trail, dprCap: Q.dpr, drawMain: Q.main, drawFw: Q.fireworks, drawRings: Q.rings,
    fwNext: 38.6, fwSparkNext: 16.6, fwStep: 0, healthDown: 0, drawFwCount: Q.fireworks
  };

  /* ------------------------------------------------------------------ canvas & GL */
  var canvas = $('c');
  var gl = null;
  function fail(msg) {
    var el = $('fatal'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
  }
  function initGL() {
    try {
      var opts = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
      gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    } catch (e) { gl = null; }
    return !!gl;
  }
  var W = 1, H = 1, DPR = 1, REF = 21;

  /* ------------------------------------------------------------------ matrices */
  function m4perspective(out, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
    out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
    out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
    out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
    return out;
  }
  function m4lookAt(out, ex, ey, ez) {
    // looking at origin from (ex,ey,ez), up = +Y
    var zx = ex, zy = ey, zz = ez; // eye - target
    var zl = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    // x = normalize(cross(up, z))
    var xx = zz, xy = 0, xz = -zx;
    var xl = Math.sqrt(xx * xx + xz * xz) || 1;
    xx /= xl; xz /= xl;
    // y = cross(z, x)
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * ex + xy * ey + xz * ez);
    out[13] = -(yx * ex + yy * ey + yz * ez);
    out[14] = -(zx * ex + zy * ey + zz * ez);
    out[15] = 1;
    return out;
  }
  function m4mul(out, a, b) {
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }
  var cam = {
    eye: new Float32Array(3), view: new Float32Array(16), proj: new Float32Array(16), pv: new Float32Array(16),
    fwd: new Float32Array(3), right: new Float32Array(3), up: new Float32Array(3),
    tanHalf: Math.tan(25 * Math.PI / 180), D: 21, yaw: 0, pitch: 0, aspect: 1
  };

  /* ------------------------------------------------------------------ GL helpers */
  var VPRE = 'precision highp float;\n';
  var FPRE = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
  function compileShader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      if (window.console) console.warn('shader compile error: ' + log + '\n' + src);
      return null;
    }
    return s;
  }
  function makeProgram(vs, fs, attribs) {
    var v = compileShader(gl.VERTEX_SHADER, VPRE + vs), f = compileShader(gl.FRAGMENT_SHADER, FPRE + fs);
    if (!v || !f) return null;
    var p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f);
    for (var i = 0; i < attribs.length; i++) gl.bindAttribLocation(p, i, attribs[i]);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      if (window.console) console.warn('link error: ' + gl.getProgramInfoLog(p));
      return null;
    }
    var o = { p: p, a: {}, u: {}, n: attribs.length };
    for (i = 0; i < attribs.length; i++) o.a[attribs[i]] = i;
    return o;
  }
  function UL(p, name) {
    if (!(name in p.u)) p.u[name] = gl.getUniformLocation(p.p, name);
    return p.u[name];
  }
  function uf(p, n, v) { var l = UL(p, n); if (l !== null) gl.uniform1f(l, v); }
  function u2(p, n, a, b) { var l = UL(p, n); if (l !== null) gl.uniform2f(l, a, b); }
  function u3(p, n, a, b, c) { var l = UL(p, n); if (l !== null) gl.uniform3f(l, a, b, c); }
  function u3v(p, n, arr) { var l = UL(p, n); if (l !== null) gl.uniform3fv(l, arr); }
  function um4(p, n, arr) { var l = UL(p, n); if (l !== null) gl.uniformMatrix4fv(l, false, arr); }
  function uTex(p, n, tex) { var l = UL(p, n); if (l !== null) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(l, 0); } }
  function vbo(data) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
  function bindA(p, name, buf, size) {
    var loc = p.a[name]; if (loc === undefined) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }
  function makeRT(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo: fbo, tex: tex, w: w, h: h };
  }
  function bindRT(rt) {
    if (rt) { gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo); gl.viewport(0, 0, rt.w, rt.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); }
  }
  function clearRT() { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }

  /* ------------------------------------------------------------------ shaders */
  var SH = {};
  SH.fsVS = [
    'attribute vec2 aPos; attribute vec2 aUv; varying vec2 vUv;',
    'void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');
  SH.nebulaFS = [
    'varying vec2 vUv; uniform float uTime; uniform float uReveal; uniform vec2 uRes;',
    'float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }',
    'float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
    '  float a=hash(i), b=hash(i+vec2(1.0,0.0)), c=hash(i+vec2(0.0,1.0)), d=hash(i+vec2(1.0,1.0));',
    '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }',
    'float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v += a*noise(p); p = p*2.03 + vec2(13.7, 7.1); a *= 0.5; } return v; }',
    'void main(){',
    '  vec2 p = (vUv - 0.5) * vec2(uRes.x/uRes.y, 1.0);',
    '  vec2 q = p * 1.55 + vec2(uTime*0.010, uTime*0.006);',
    '  float n1 = fbm(q + vec2(1.7, 9.2));',
    '  float n2 = fbm(q*1.7 + vec2(8.3, 2.8) + n1*1.1);',
    '  float n3 = fbm(q*3.1 + vec2(3.1, 6.4) + n2*0.9);',
    '  vec3 col = vec3(0.012, 0.008, 0.036);',
    '  col += vec3(0.13, 0.06, 0.34) * smoothstep(0.35, 0.95, n1);',
    '  col += vec3(0.40, 0.08, 0.36) * smoothstep(0.50, 0.96, n2) * 0.95;',
    '  col += vec3(0.06, 0.21, 0.52) * smoothstep(0.42, 0.98, n3) * 1.0;',
    '  col += vec3(0.50, 0.20, 0.36) * smoothstep(0.72, 0.99, n2*n3*1.9) * 0.6;',
    '  float r = length(p * vec2(0.92, 1.0));',
    '  col *= 1.0 - smoothstep(0.30, 1.08, r) * 0.82;',
    '  col += vec3(0.075, 0.04, 0.16) * smoothstep(0.62, 0.0, r) * 0.55;',
    '  col *= uReveal;',
    '  col += (hash(vUv*uRes + fract(uTime)) - 0.5) * 0.012;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');
  SH.texFS = 'varying vec2 vUv; uniform sampler2D uTex; uniform float uMul; void main(){ gl_FragColor = vec4(texture2D(uTex, vUv).rgb * uMul, 1.0); }';
  SH.glowVS = 'attribute vec2 aPos; varying vec2 vUv; uniform vec2 uCenter; uniform vec2 uHalf; void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(uCenter + aPos * uHalf, 0.0, 1.0); }';
  SH.glowFS = 'varying vec2 vUv; uniform vec3 uColor; uniform float uOpacity; void main(){ vec2 p = vUv*2.0-1.0; float d = length(p); if(d>1.0) discard; float a = pow(max(0.0,1.0-d), 2.0); vec3 col = mix(vec3(1.0,1.0,1.0), uColor, smoothstep(0.0, 0.55, d)); gl_FragColor = vec4(col * a * uOpacity, 1.0); }';

  SH.starsVS = [
    'attribute vec3 aPos; attribute vec3 aColor; attribute float aSize; attribute float aPhase;',
    'uniform float uTime, uPixelRatio, uRefDist, uOpacity; uniform mat4 uPV, uV;',
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  vec3 p = aPos; float ang = uTime*0.012; float c=cos(ang), s=sin(ang);',
    '  p.xz = vec2(p.x*c - p.z*s, p.x*s + p.z*c);',
    '  vColor = aColor;',
    '  float tw = 0.55 + 0.45*sin(uTime*(1.0 + 1.4*aPhase) + aPhase*50.0);',
    '  vAlpha = uOpacity * tw;',
    '  vec4 mv = uV * vec4(p, 1.0);',
    '  gl_Position = uPV * vec4(p, 1.0);',
    '  gl_PointSize = aSize * uPixelRatio * (uRefDist / max(1.0, -mv.z)) * 1.35;',
    '}'
  ].join('\n');
  SH.starsFS = 'varying vec3 vColor; varying float vAlpha; void main(){ vec2 pc = gl_PointCoord - 0.5; float d = length(pc)*2.0; if (d > 1.0) discard; float a = pow(1.0 - d, 2.2); gl_FragColor = vec4(vColor * a * vAlpha * 0.85, 1.0); }';

  SH.dustVS = [
    'attribute vec3 aPos; attribute vec3 aColor; attribute float aSize; attribute float aSeed;',
    'uniform float uTime, uPixelRatio, uRefDist, uOpacity; uniform mat4 uPV, uV;',
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  vec3 p = aPos;',
    '  float ang = uTime*0.018; float c=cos(ang), s=sin(ang);',
    '  p.xz = vec2(p.x*c - p.z*s, p.x*s + p.z*c);',
    '  p += vec3(sin(uTime*0.33 + aSeed*31.0), cos(uTime*0.27 + aSeed*17.0), sin(uTime*0.21 + aSeed*23.0)) * 0.55;',
    '  vColor = aColor * (0.7 + 0.3*sin(uTime*1.6 + aSeed*40.0));',
    '  vAlpha = uOpacity * (0.55 + 0.45*aSeed);',
    '  vec4 mv = uV * vec4(p, 1.0);',
    '  gl_Position = uPV * vec4(p, 1.0);',
    '  gl_PointSize = aSize * uPixelRatio * (uRefDist / max(1.0, -mv.z)) * 1.15;',
    '}'
  ].join('\n');
  SH.dustFS = 'varying vec3 vColor; varying float vAlpha; void main(){ vec2 pc = gl_PointCoord - 0.5; float d = length(pc)*2.0; if (d > 1.0) discard; float a = pow(1.0 - d, 2.0); gl_FragColor = vec4(vColor * a * vAlpha * 0.5, 1.0); }';

  SH.mainVS = [
    'uniform float uTime, uPixelRatio, uRefDist, uIntro, uBurst, uKick, uFinal, uW0, uW1, uW2, uW3, uAttract, uAttractRadius, uSizeBoost;',
    'uniform vec3 uAttractPos; uniform mat4 uPV, uV;',
    'attribute vec3 aPos, aP1, aP2, aP3;',
    'attribute vec3 aC1, aC2, aC3;',
    'attribute vec4 aRnd;',
    'varying vec3 vColor; varying float vAlpha;',
    'vec3 hsv2rgb(float h, float s, float v){',
    '  vec3 k = vec3(1.0, 2.0/3.0, 1.0/3.0);',
    '  vec3 p = abs(fract(vec3(h) + k) * 6.0 - 3.0);',
    '  return v * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s);',
    '}',
    'float hash1(float n){ return fract(sin(n * 127.1) * 43758.5453); }',
    'void main(){',
    '  vec3 p0 = aPos * (1.0 + 1.6*(1.0 - uIntro));',
    '  float ga = uTime * 0.12 + aRnd.z * 2.0 + length(aP1.xy) * 0.05;',
    '  float cs = cos(ga), sn = sin(ga);',
    '  vec3 pg = aP1;',
    '  pg.xy = vec2(pg.x*cs - pg.y*sn, pg.x*sn + pg.y*cs);',
    '  float tilt = 0.52; float tcs = cos(tilt), tsn = sin(tilt);',
    '  pg = vec3(pg.x, pg.y*tcs - pg.z*tsn, pg.y*tsn + pg.z*tcs);',
    '  pg.y += sin(uTime*0.5 + aRnd.z*6.28) * 0.05;',
    '  vec3 ph = aP2 * (1.0 + 0.05*sin(uTime*1.8 + aRnd.z*2.0) + uKick*0.30 + uFinal*0.09);',
    '  float flowA = 0.045*sin(uTime*0.8 + length(ph.xy)*1.1 + aRnd.z*0.8);',
    '  ph.xy = vec2(ph.x*cos(flowA) - ph.y*sin(flowA), ph.x*sin(flowA) + ph.y*cos(flowA));',
    '  float hyaw = 0.26*sin(uTime*0.45 + 0.6);',
    '  vec3 ph2 = ph;',
    '  ph.x = ph2.x*cos(hyaw) - ph2.z*sin(hyaw)*0.55;',
    '  ph.z = ph2.x*sin(hyaw) + ph2.z*cos(hyaw);',
    '  ph.y += sin(uTime*1.2 + aRnd.z*6.28) * 0.03;',
    '  vec3 pt = aP3;',
    '  pt.y += sin(uTime*0.9 + aRnd.z*6.28) * 0.015;',
    '  pt.x += sin(uTime*0.6 + aRnd.w*6.28) * 0.008;',
    '  vec3 pos = p0*uW0 + pg*uW1 + ph*uW2 + pt*uW3;',
    '  pos += vec3(sin(uTime*0.6 + aRnd.z*17.0), cos(uTime*0.8 + aRnd.w*13.0), sin(uTime*0.5 + aRnd.z*9.0)) * (0.035 + 0.03*aRnd.w) * (1.0 - uW3*0.65);',
    '  float h1 = hash1(aRnd.z*91.7 + aRnd.w*37.3);',
    '  float h2 = hash1(aRnd.z*57.1 + 11.3);',
    '  float h3 = hash1(aRnd.w*77.7 + 5.9);',
    '  float kind = hash1(aRnd.z*31.7 + 2.2);',
    '  vec3 dir = normalize(vec3(h1*2.0-1.0, h2*2.0-1.0, h3*2.0-1.0) + vec3(1e-4));',
    '  float ang = h1*6.2831;',
    '  if (kind >= 0.62 && kind < 0.80) {',
    '    dir = normalize(dir + 0.9*cross(dir, vec3(0.2, 1.0, 0.1)) + 0.2*vec3(sin(ang), 0.0, cos(ang)));',
    '  } else if (kind >= 0.80) {',
    '    vec3 rd = vec3(cos(ang), sin(ang)*0.35, sin(ang)*0.85);',
    '    float tl = h2*1.4 - 0.7;',
    '    rd = vec3(rd.x, rd.y*cos(tl) - rd.z*sin(tl), rd.y*sin(tl) + rd.z*cos(tl));',
    '    dir = normalize(mix(dir, rd, 0.85));',
    '  }',
    '  if (h3 > 0.82) { dir.z = abs(dir.z) + 0.35; dir = normalize(dir); }',
    '  float bdist = 2.8 + pow(aRnd.w, 1.4) * 9.0;',
    '  pos += dir * bdist * uBurst;',
    '  vec3 d = pos - uAttractPos; float dl = length(d) + 1e-4;',
    '  float pull = smoothstep(uAttractRadius, 0.0, dl) * uAttract;',
    '  pos = mix(pos, uAttractPos + d/dl * 0.18, pull * 0.9);',
    '  float fh = fract(aRnd.z*3.0 + aRnd.w*1.7);',
    '  vec3 c0 = hsv2rgb(0.55 + 0.45*fh, 0.45 + 0.3*fract(aRnd.z*9.1), 1.0);',
    '  c0 = mix(c0, vec3(1.0, 0.93, 0.88), 0.35);',
    '  float rh = fract(atan(aP2.y, aP2.x)/6.2831 + length(aP2.xy)*0.11 + aRnd.z*0.15 + uTime*0.02);',
    '  vec3 c4 = hsv2rgb(rh, 0.80, 1.0);',
    '  c4 = mix(c4, vec3(1.0, 0.96, 0.86), step(0.86, fract(aRnd.w*13.1)) * 0.75);',
    '  vec3 c2 = mix(aC2, c4, uFinal);',
    '  vec3 col = c0*uW0 + aC1*uW1 + c2*uW2 + aC3*uW3;',
    '  col *= 0.80 + 0.20*sin(uTime*1.7 + aRnd.z*40.0 + pos.x*0.8);',
    '  vColor = col;',
    '  vAlpha = uIntro * (0.55 + 0.45*aRnd.w);',
    '  vec4 mv = uV * vec4(pos, 1.0);',
    '  gl_Position = uPV * vec4(pos, 1.0);',
    '  float boost = 1.0 + 0.78*uW3 + 0.14*uW2 + 0.22*uW0;',
    '  float sz = 2.0 + 1.8*aRnd.y;',
    '  gl_PointSize = clamp(sz * boost * uSizeBoost * uPixelRatio * (uRefDist / max(1.0, -mv.z)), 0.8, 44.0 * uPixelRatio);',
    '}'
  ].join('\n');
  SH.mainFS = [
    'varying vec3 vColor; varying float vAlpha; uniform float uBright; uniform float uW2;',
    'void main(){',
    '  vec2 pc = gl_PointCoord - 0.5; float d = length(pc) * 2.0;',
    '  if (d > 1.0) discard;',
    '  float soft = pow(1.0 - d, 1.8);',
    '  float core = pow(max(0.0, 1.0 - d*1.8), 3.0);',
    '  float a = (soft*0.75 + core*0.55) * vAlpha;',
    '  gl_FragColor = vec4(vColor * a * uBright * mix(1.0, 0.68, uW2), 1.0);',
    '}'
  ].join('\n');

  SH.ringVS = [
    'attribute vec4 aRing; attribute float aAngle; attribute vec3 aColor; attribute float aSize; attribute float aSeed;',
    'uniform float uTime, uPixelRatio, uRefDist, uOpacity, uKick; uniform mat4 uPV, uV;',
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  float ang = aAngle + uTime * aRing.w;',
    '  vec3 p = vec3(cos(ang), sin(ang), 0.0) * aRing.x;',
    '  float cx = cos(aRing.y), sx = sin(aRing.y);',
    '  p = vec3(p.x, p.y*cx - p.z*sx, p.y*sx + p.z*cx);',
    '  float cz = cos(aRing.z), sz = sin(aRing.z);',
    '  p = vec3(p.x*cz - p.y*sz, p.x*sz + p.y*cz, p.z);',
    '  p += vec3(sin(uTime*0.9 + aSeed*6.28), cos(uTime*0.7 + aSeed*4.0), sin(uTime*0.5 + aSeed*8.0)) * 0.05;',
    '  float sc = 1.0 + 0.04*sin(uTime*1.8) + uKick*0.1;',
    '  p *= sc;',
    '  vColor = aColor * (0.75 + 0.25*sin(uTime*2.2 + aSeed*40.0));',
    '  vAlpha = uOpacity;',
    '  vec4 mv = uV * vec4(p, 1.0);',
    '  gl_Position = uPV * vec4(p, 1.0);',
    '  gl_PointSize = clamp(aSize * uPixelRatio * (uRefDist / max(1.0, -mv.z)) * 1.35, 0.8, 30.0 * uPixelRatio);',
    '}'
  ].join('\n');
  SH.ringFS = 'varying vec3 vColor; varying float vAlpha; uniform float uBright; void main(){ vec2 pc=gl_PointCoord-0.5; float d=length(pc)*2.0; if(d>1.0) discard; float a=pow(1.0-d,1.8); gl_FragColor=vec4(vColor*a*vAlpha*uBright,1.0); }';

  SH.coreVS = [
    'attribute vec3 aPos; attribute vec3 aColor; attribute float aSize; attribute float aSeed;',
    'uniform float uTime, uPixelRatio, uRefDist, uOpacity, uKick; uniform mat4 uPV, uV;',
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  vec3 p = aPos * (1.0 + 0.06*sin(uTime*2.0) + uKick*0.25);',
    '  float ca = uTime*0.35;',
    '  p = vec3(p.x*cos(ca) - p.z*sin(ca), p.y, p.x*sin(ca) + p.z*cos(ca));',
    '  p += vec3(sin(uTime*0.8 + aSeed*30.0), cos(uTime*0.7 + aSeed*21.0), sin(uTime*0.6 + aSeed*11.0)) * 0.025;',
    '  vColor = aColor * (0.8 + 0.2*sin(uTime*2.6 + aSeed*40.0));',
    '  vAlpha = uOpacity;',
    '  vec4 mv = uV * vec4(p, 1.0);',
    '  gl_Position = uPV * vec4(p, 1.0);',
    '  gl_PointSize = clamp(aSize * uPixelRatio * (uRefDist / max(1.0, -mv.z)) * 1.3, 0.8, 30.0 * uPixelRatio);',
    '}'
  ].join('\n');
  SH.coreFS = 'varying vec3 vColor; varying float vAlpha; uniform float uBright; void main(){ vec2 pc=gl_PointCoord-0.5; float d=length(pc)*2.0; if(d>1.0) discard; float a=pow(1.0-d,1.6)+0.4*pow(max(0.0,1.0-d*1.7),3.0); gl_FragColor=vec4(vColor*a*vAlpha*uBright,1.0); }';

  SH.fwVS = [
    'attribute vec3 aOrigin; attribute vec3 aVel; attribute vec3 aColor; attribute float aStart, aLife, aSize, aGrav;',
    'uniform float uTime, uPixelRatio, uRefDist; uniform mat4 uPV, uV;',
    'varying vec3 vColor; varying float vAlpha;',
    'void main(){',
    '  float t = uTime - aStart;',
    '  if (t < 0.0 || t > aLife) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vColor = vec3(0.0); return; }',
    '  float u = t / aLife;',
    '  vec3 p = aOrigin + aVel * t + vec3(0.0, -aGrav, 0.0) * t * t;',
    '  float fade = smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.45, 1.0, u));',
    '  float tw = 0.62 + 0.38*sin(uTime*22.0 + aStart*33.0 + aOrigin.x*17.0);',
    '  vAlpha = fade * tw;',
    '  vColor = aColor * (0.85 + 0.5*(1.0 - u));',
    '  vec4 mv = uV * vec4(p, 1.0);',
    '  gl_Position = uPV * vec4(p, 1.0);',
    '  gl_PointSize = clamp(aSize * uPixelRatio * (uRefDist / max(1.0, -mv.z)) * (0.55 + 0.75*(1.0-u)), 0.8, 40.0 * uPixelRatio);',
    '}'
  ].join('\n');
  SH.fwFS = 'varying vec3 vColor; varying float vAlpha; uniform float uBright; void main(){ vec2 pc = gl_PointCoord - 0.5; float d = length(pc)*2.0; if (d > 1.0) discard; float a = pow(1.0 - d, 1.7) + 0.45*pow(max(0.0, 1.0 - d*1.8), 3.0); gl_FragColor = vec4(vColor * a * vAlpha * uBright, 1.0); }';

  /* ------------------------------------------------------------------ GL resources (rebuildable after context loss) */
  var R = { prog: {}, buf: {}, rt: { bg: null, trailA: null, trailB: null }, bgW: 0, bgH: 0, trailW: 0, trailH: 0 };
  var quadPos, quadUv;
  var mainArr, ringsArr, coreArr, starsArr, dustArr, fwArr;

  function buildPrograms() {
    R.prog.bg = makeProgram(SH.fsVS, SH.nebulaFS, ['aPos', 'aUv']);
    R.prog.tex = makeProgram(SH.fsVS, SH.texFS, ['aPos', 'aUv']);
    R.prog.glow = makeProgram(SH.glowVS, SH.glowFS, ['aPos']);
    R.prog.stars = makeProgram(SH.starsVS, SH.starsFS, ['aPos', 'aColor', 'aSize', 'aPhase']);
    R.prog.dust = makeProgram(SH.dustVS, SH.dustFS, ['aPos', 'aColor', 'aSize', 'aSeed']);
    R.prog.main = makeProgram(SH.mainVS, SH.mainFS, ['aPos', 'aP1', 'aP2', 'aP3', 'aC1', 'aC2', 'aC3', 'aRnd']);
    R.prog.ring = makeProgram(SH.ringVS, SH.ringFS, ['aRing', 'aAngle', 'aColor', 'aSize', 'aSeed']);
    R.prog.core = makeProgram(SH.coreVS, SH.coreFS, ['aPos', 'aColor', 'aSize', 'aSeed']);
    R.prog.fw = makeProgram(SH.fwVS, SH.fwFS, ['aOrigin', 'aVel', 'aColor', 'aStart', 'aLife', 'aSize', 'aGrav']);
    return !!(R.prog.bg && R.prog.tex && R.prog.glow && R.prog.stars && R.prog.dust && R.prog.main && R.prog.ring && R.prog.core && R.prog.fw);
  }

  function uploadBuffers() {
    R.buf.quadPos = vbo(quadPos);
    R.buf.quadUv = vbo(quadUv);
    // stars
    R.buf.stars = {
      aPos: vbo(starsArr.pos), aColor: vbo(starsArr.col), aSize: vbo(starsArr.size), aPhase: vbo(starsArr.phase)
    };
    R.buf.dust = {
      aPos: vbo(dustArr.pos), aColor: vbo(dustArr.col), aSize: vbo(dustArr.size), aSeed: vbo(dustArr.seed)
    };
    R.buf.main = {
      aPos: vbo(mainArr.pos), aP1: vbo(mainArr.p1), aP2: vbo(mainArr.p2), aP3: vbo(mainArr.p3),
      aC1: vbo(mainArr.c1), aC2: vbo(mainArr.c2), aC3: vbo(mainArr.c3), aRnd: vbo(mainArr.rnd)
    };
    R.buf.ring = {
      aRing: vbo(ringsArr.ring), aAngle: vbo(ringsArr.angle), aColor: vbo(ringsArr.col), aSize: vbo(ringsArr.size), aSeed: vbo(ringsArr.seed)
    };
    R.buf.core = {
      aPos: vbo(coreArr.pos), aColor: vbo(coreArr.col), aSize: vbo(coreArr.size), aSeed: vbo(coreArr.seed)
    };
    R.buf.fw = {
      aOrigin: vbo(fwArr.origin), aVel: vbo(fwArr.vel), aColor: vbo(fwArr.col), aStart: vbo(fwArr.start),
      aLife: vbo(fwArr.life), aSize: vbo(fwArr.size), aGrav: vbo(fwArr.grav)
    };
  }
  function uploadFw() {
    var b = R.buf.fw;
    var names = [['aOrigin', 'origin'], ['aVel', 'vel'], ['aColor', 'col'], ['aStart', 'start'], ['aLife', 'life'], ['aSize', 'size'], ['aGrav', 'grav']];
    for (var i = 0; i < names.length; i++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b[names[i][0]]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fwArr[names[i][1]]);
    }
  }
  function ensureRTs() {
    var bw = 220, bh = Math.max(1, Math.round(220 * H / W));
    if (!R.rt.bg || R.bgW !== bw || R.bgH !== bh) {
      R.bgW = bw; R.bgH = bh;
      R.rt.bg = makeRT(bw, bh);
    }
    if (state.trail) {
      var tw = Math.max(1, Math.round(W * DPR * Q.trailScale));
      var th = Math.max(1, Math.round(H * DPR * Q.trailScale));
      if (!R.rt.trailA || R.trailW !== tw || R.trailH !== th) {
        R.trailW = tw; R.trailH = th;
        R.rt.trailA = makeRT(tw, th); R.rt.trailB = makeRT(tw, th);
        bindRT(R.rt.trailA); clearRT();
        bindRT(R.rt.trailB); clearRT();
        bindRT(null);
      }
    }
  }

  /* ================================================================== DATA BUILDERS */
  function heartInsideVal(x, y) {
    var a = x * x + y * y - 1;
    return a * a * a - x * x * y * y * y;
  }
  function heartInside(x, y) { return heartInsideVal(x, y) <= 0; }
  function sampleHeartPoint() {
    for (var k = 0; k < 200; k++) {
      var x = rand(-1.08, 1.08), y = rand(-1.22, 1.32);
      if (heartInside(x, y)) return [x, y];
    }
    return [0, 0];
  }
  var HEART_OUTLINE = (function () {
    var arr = [];
    for (var i = 0; i < 160; i++) {
      var t = i / 160 * TAU;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      arr.push([x / 17, y / 17]);
    }
    return arr;
  })();
  function drawHeartGlyph(ctx, cx, cy, size) {
    ctx.beginPath();
    for (var i = 0; i < HEART_OUTLINE.length; i++) {
      var px = cx + HEART_OUTLINE[i][0] * size * 0.5;
      var py = cy - HEART_OUTLINE[i][1] * size * 0.5;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  function sampleText(N) {
    var CVW = 1800, CVH = 540;
    var cv = document.createElement('canvas'); cv.width = CVW; cv.height = CVH;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CVW, CVH);
    ctx.fillStyle = '#fff';
    var fs = 190;
    ctx.font = '800 ' + fs + 'px "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    var text = '宝宝好喜欢你';
    var tw = ctx.measureText(text).width;
    var heartW = fs * 0.95, gap = fs * 0.14;
    var totalW = tw + gap + heartW;
    var x0 = (CVW - totalW) / 2, y0 = CVH / 2 + fs * 0.04;
    ctx.fillText(text, x0, y0);
    drawHeartGlyph(ctx, x0 + tw + gap + heartW / 2, y0 - fs * 0.02, heartW * 0.9);
    ctx.fill();
    var img = ctx.getImageData(0, 0, CVW, CVH).data;
    var pts = [], minX = CVW, maxX = 0, minY = CVH, maxY = 0;
    for (var y = 0; y < CVH; y++) {
      for (var x = 0; x < CVW; x++) {
        if (img[(y * CVW + x) * 4] > 128) {
          pts.push(x, y);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    var count = pts.length / 2;
    var worldW = 6.7;
    var scale = worldW / Math.max(1, maxX - minX);
    var cxPx = (minX + maxX) / 2, cyPx = (minY + maxY) / 2;
    var heartStartPx = x0 + tw + gap * 0.4;
    var out = [];
    if (!count) {
      for (var i = 0; i < N; i++) out.push({ x: rand(-3.5, 3.5), y: rand(-0.6, 0.6), z: 0, heart: false, u: Math.random() });
      return { pts: out, height: 1.2 };
    }
    for (var n = 0; n < N; n++) {
      var idx = Math.floor(Math.random() * count) * 2;
      var sx = pts[idx] + rand(-0.5, 0.5), sy = pts[idx + 1] + rand(-0.5, 0.5);
      out.push({
        x: (sx - cxPx) * scale,
        y: -(sy - cyPx) * scale,
        z: gauss() * 0.10,
        heart: sx > heartStartPx,
        u: (sx - minX) / Math.max(1, maxX - minX)
      });
    }
    return { pts: out, height: (maxY - minY) * scale, width: worldW };
  }
  var TEXT_STOPS = [
    [0.00, 0.94], [0.16, 0.90], [0.34, 0.78], [0.52, 0.62], [0.68, 0.56], [0.82, 0.11], [0.93, 0.95], [1.00, 0.94]
  ];
  function textHue(u) {
    for (var i = 0; i < TEXT_STOPS.length - 1; i++) {
      var a = TEXT_STOPS[i], b = TEXT_STOPS[i + 1];
      if (u >= a[0] && u <= b[0]) {
        var t = (u - a[0]) / Math.max(1e-6, b[0] - a[0]);
        return lerp(a[1], b[1], t);
      }
    }
    return 0.94;
  }
  var textInfo = sampleText(Q.main);

  function buildStars(n) {
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var u = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1), r = 28 + Math.pow(Math.random(), 0.6) * 70;
      pos[i * 3] = r * Math.sin(v) * Math.cos(u);
      pos[i * 3 + 1] = r * Math.cos(v) * 0.85;
      pos[i * 3 + 2] = r * Math.sin(v) * Math.sin(u) - 10;
      var c = hsv(rand(0, 1), rand(0.25, 0.6), 1);
      if (Math.random() < 0.55) c = [1, 0.94, 0.98];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      size[i] = rand(0.9, 2.6) * (Math.random() < 0.08 ? 1.9 : 1);
      phase[i] = Math.random();
    }
    return { pos: pos, col: col, size: size, phase: phase, n: n };
  }
  function buildDust(n) {
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var u = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1), r = 4.5 + Math.pow(Math.random(), 0.7) * 14;
      pos[i * 3] = r * Math.sin(v) * Math.cos(u);
      pos[i * 3 + 1] = r * Math.cos(v) * 0.9;
      pos[i * 3 + 2] = r * Math.sin(v) * Math.sin(u) - 2.0;
      var c = hsv(Math.random(), rand(0.45, 0.85), 1);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      size[i] = rand(1.2, 3.2);
      seed[i] = Math.random();
    }
    return { pos: pos, col: col, size: size, seed: seed, n: n };
  }
  function buildMain(n) {
    var pos0 = new Float32Array(n * 3), p1 = new Float32Array(n * 3), p2 = new Float32Array(n * 3), p3 = new Float32Array(n * 3);
    var c1 = new Float32Array(n * 3), c2 = new Float32Array(n * 3), c3 = new Float32Array(n * 3), rndA = new Float32Array(n * 4);
    var S_HEART = 3.32;
    function ran(a, b) { return a + Math.random() * (b - a); }
    for (var i = 0; i < n; i++) {
      var i3 = i * 3;
      var u = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1), r = 4.5 + Math.pow(Math.random(), 0.7) * 17;
      pos0[i3] = r * Math.sin(v) * Math.cos(u) * 0.9;
      pos0[i3 + 1] = r * Math.cos(v) * 0.85;
      pos0[i3 + 2] = r * Math.sin(v) * Math.sin(u) * 0.75 - 1.5;
      var gx, gy, gz, arm, rr, a, y2;
      if (Math.random() < 0.17) {
        rr = Math.pow(Math.random(), 1.7) * 0.95; a = Math.random() * TAU;
        gx = rr * Math.cos(a); gy = rr * Math.sin(a); gz = gauss() * 0.34 * (1 - rr * 0.7);
      } else {
        arm = Math.floor(Math.random() * 4);
        rr = 0.42 + Math.pow(Math.random(), 0.62) * 3.30;
        a = arm * TAU / 4 + rr * 1.55 + gauss() * 0.26 * (0.55 + 0.45 / rr);
        gx = rr * Math.cos(a); gy = rr * Math.sin(a); gz = gauss() * 0.09 * (1.1 - rr / 4.2);
      }
      p1[i3] = gx; p1[i3 + 1] = gy + 0.12; p1[i3 + 2] = gz;
      var gh, gs, gv = 1;
      if (rr < 0.9) { gh = 0.11; gs = 0.35; gv = 1.0; }
      else { var k = clamp((rr - 0.9) / 3.0, 0, 1); gh = lerp(0.96, 0.58, Math.pow(k, 0.85)) + rand(-0.03, 0.03); gs = 0.78; gv = 1.0; }
      var gc = hsv(gh, gs, gv);
      if (Math.random() < 0.07) gc = [1, 0.95, 0.85];
      c1[i3] = gc[0]; c1[i3 + 1] = gc[1]; c1[i3 + 2] = gc[2];
      var hp = sampleHeartPoint(), hx = hp[0], hy = hp[1];
      var s = Math.sqrt((hx / 1.06) * (hx / 1.06) + ((hy + 0.03) / 1.26) * ((hy + 0.03) / 1.26));
      var edgeE = clamp(-heartInsideVal(hx, hy), 0, 1);
      var zmax = 0.34 * Math.sqrt(Math.max(0, 1 - s * s));
      var hz = (Math.random() < 0.72) ? (Math.random() < 0.5 ? 1 : -1) * S_HEART * zmax * rand(0.80, 1.0) : S_HEART * zmax * rand(-0.95, 0.95);
      p2[i3] = hx * S_HEART;
      p2[i3 + 1] = hy * S_HEART - 0.18;
      p2[i3 + 2] = hz;
      var hc, hs2, hv2 = 1;
      if (edgeE < 0.09) { hc = rand(0.93, 0.995); hs2 = rand(0.72, 0.86); }
      else if (edgeE < 0.33) {
        var kk = Math.random();
        hc = kk < 0.42 ? rand(0.74, 0.80) : (kk < 0.74 ? rand(0.58, 0.64) : rand(0.50, 0.54));
        hs2 = rand(0.62, 0.80);
      } else {
        if (Math.random() < 0.62) { hc = rand(0.09, 0.13); hs2 = rand(0.35, 0.55); }
        else { hc = 0.12; hs2 = 0.06; hv2 = 1.0; }
      }
      hc += rand(-0.015, 0.015);
      var hcol = hsv(hc, hs2, hv2);
      c2[i3] = hcol[0]; c2[i3 + 1] = hcol[1]; c2[i3 + 2] = hcol[2];
      var tp = textInfo.pts[i];
      p3[i3] = tp.x; p3[i3 + 1] = tp.y; p3[i3 + 2] = tp.z;
      var tc;
      if (tp.heart) {
        tc = hsv(rand(0.95, 1.0), 0.78, 1.0);
        if (Math.random() < 0.12) tc = hsv(0.11, 0.4, 1.0);
      } else {
        var th = textHue(tp.u);
        tc = hsv(th + rand(-0.015, 0.015), ran(0.72, 0.88), 1.0);
        if (Math.random() < 0.08) tc = hsv(0.11, 0.35, 1.0);
        if (Math.random() < 0.06) tc = [1, 0.97, 1];
      }
      c3[i3] = tc[0]; c3[i3 + 1] = tc[1]; c3[i3 + 2] = tc[2];
      rndA[i * 4] = rand(0, 1) * 0.8 + 0.2;
      rndA[i * 4 + 1] = Math.random();
      rndA[i * 4 + 2] = Math.random();
      rndA[i * 4 + 3] = Math.random();
    }
    return { pos: pos0, p1: p1, p2: p2, p3: p3, c1: c1, c2: c2, c3: c3, rnd: rndA, n: n };
  }
  function buildRings(n) {
    var ring = new Float32Array(n * 4), angle = new Float32Array(n), col = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    var radii = [3.9, 4.55, 5.2], tiltX = [0.38, -0.55, 0.95], tiltZ = [0.18, 0.55, -0.32], speed = [0.17, -0.12, 0.085];
    for (var i = 0; i < n; i++) {
      var r = i % 3;
      ring[i * 4] = radii[r] + gauss() * 0.05;
      ring[i * 4 + 1] = tiltX[r];
      ring[i * 4 + 2] = tiltZ[r];
      ring[i * 4 + 3] = speed[r];
      angle[i] = Math.random() * TAU;
      var c = hsv((i / n) * 3.0 % 1, 0.8, 1);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      size[i] = rand(1.5, 3.1);
      seed[i] = Math.random();
    }
    return { ring: ring, angle: angle, col: col, size: size, seed: seed, n: n };
  }
  function buildCore(n) {
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var hp = sampleHeartPoint(), x = hp[0] * 0.72, y = hp[1] * 0.72, s = Math.sqrt(x * x + y * y);
      pos[i * 3] = x; pos[i * 3 + 1] = y - 0.03; pos[i * 3 + 2] = gauss() * 0.16 * (0.4 + 0.6 * Math.max(0, 1 - s));
      var c = Math.random() < 0.4 ? hsv(rand(0.10, 0.13), 0.55, 1) : hsv(rand(0.92, 0.99), 0.7, 1);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      size[i] = rand(1.3, 2.8);
      seed[i] = Math.random();
    }
    return { pos: pos, col: col, size: size, seed: seed, n: n };
  }
  function buildFw(n) {
    var origin = new Float32Array(n * 3), vel = new Float32Array(n * 3), col = new Float32Array(n * 3);
    var start = new Float32Array(n), life = new Float32Array(n), size = new Float32Array(n), grav = new Float32Array(n);
    for (var i = 0; i < n; i++) { start[i] = -1e6; life[i] = 0.01; size[i] = 2; grav[i] = 1; col[i * 3] = 1; col[i * 3 + 1] = 1; col[i * 3 + 2] = 1; }
    return { origin: origin, vel: vel, col: col, start: start, life: life, size: size, grav: grav, n: n, idx: 0 };
  }

  var mainUniforms = {};
  var glowTexPink = null; // procedural glow, no textures

  function buildAllData() {
    starsArr = buildStars(Q.stars);
    dustArr = buildDust(Q.dust);
    mainArr = buildMain(Q.main);
    ringsArr = buildRings(Q.rings);
    coreArr = buildCore(Q.core);
    fwArr = buildFw(Q.fireworks);
  }

  /* ================================================================== FIREWORKS SPAWN */
  function fwSpawn(origin, vel, color, life, size, grav, start) {
    var i = fwArr.idx % fwArr.n; fwArr.idx++;
    fwArr.origin[i * 3] = origin[0]; fwArr.origin[i * 3 + 1] = origin[1]; fwArr.origin[i * 3 + 2] = origin[2];
    fwArr.vel[i * 3] = vel[0]; fwArr.vel[i * 3 + 1] = vel[1]; fwArr.vel[i * 3 + 2] = vel[2];
    fwArr.col[i * 3] = color[0]; fwArr.col[i * 3 + 1] = color[1]; fwArr.col[i * 3 + 2] = color[2];
    fwArr.start[i] = start; fwArr.life[i] = life; fwArr.size[i] = size; fwArr.grav[i] = grav;
  }
  function fwCommit() { if (gl && R.buf.fw) uploadFw(); }
  function fwClear() {
    var s = fwArr.start;
    for (var i = 0; i < s.length; i++) s[i] = -1e6;
    fwCommit();
  }
  function fireworkRing(center, count, radiusSpeed, start, scale) {
    scale = scale || 1;
    var axisTiltX = rand(-0.9, 0.9), axisTiltY = rand(-0.9, 0.9);
    var h0 = Math.random();
    var ct = Math.cos(axisTiltX), st = Math.sin(axisTiltX), cy = Math.cos(axisTiltY), sy = Math.sin(axisTiltY);
    for (var i = 0; i < count; i++) {
      var a = i / count * TAU + rand(-0.02, 0.02);
      var dirx = Math.cos(a), diry = Math.sin(a), dirz = 0;
      var x1 = dirx, y1 = diry * ct - dirz * st, z1 = diry * st + dirz * ct;
      var x2 = x1 * cy + z1 * sy, z2 = -x1 * sy + z1 * cy;
      var sp = radiusSpeed * rand(0.86, 1.12) * scale;
      var col = hsv((h0 + i / count * 0.9) % 1, 0.85, 1);
      fwSpawn(center, [x2 * sp, y1 * sp, z2 * sp], col, rand(1.5, 2.1), rand(1.6, 3.0) * scale, 0.75, start);
    }
    fwCommit();
  }
  function fireworkHeart(center, count, speed, start, scale) {
    scale = scale || 1;
    var tiltX = rand(-0.4, 0.4), tiltY = rand(-0.5, 0.5);
    var ct = Math.cos(tiltX), st = Math.sin(tiltX), cy = Math.cos(tiltY), sy = Math.sin(tiltY);
    for (var i = 0; i < count; i++) {
      var hp = HEART_OUTLINE[Math.floor(Math.random() * HEART_OUTLINE.length)];
      var x = hp[0] * 1.5, y = hp[1] * 1.5, z = 0;
      var y1 = y * ct - z * st, z1 = y * st + z * ct;
      var x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
      var sp = speed * rand(0.9, 1.1) * scale;
      var col = hsv(rand(0.90, 1.0) + (Math.random() < 0.25 ? -0.06 : 0), rand(0.65, 0.9), 1);
      if (Math.random() < 0.08) col = hsv(0.11, 0.45, 1);
      fwSpawn(center, [x2 * sp, y1 * sp, z2 * sp], col, rand(1.6, 2.2), rand(1.6, 3.0) * scale, 0.55, start);
    }
    fwCommit();
  }
  function fireworkWaterfall(center, count, start) {
    for (var i = 0; i < count; i++) {
      var ox = center[0] + rand(-0.5, 0.5), oy = center[1] + rand(-0.2, 0.2), oz = center[2] + rand(-0.4, 0.4);
      var vx = rand(-0.8, 0.8), vy = rand(-0.3, 1.1), vz = rand(-0.5, 0.5);
      var col = hsv(rand(0.09, 0.14), rand(0.4, 0.7), 1);
      if (Math.random() < 0.2) col = [1, 0.97, 0.9];
      fwSpawn([ox, oy, oz], [vx, vy, vz], col, rand(1.5, 2.4), rand(1.4, 2.8), rand(4.2, 6.5), start + rand(0, 0.35));
    }
    fwCommit();
  }
  function fireworkSparkle(center, count, start) {
    for (var i = 0; i < count; i++) {
      var u = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1), sp = rand(0.5, 1.8);
      var col = Math.random() < 0.55 ? hsv(rand(0.09, 0.14), rand(0.35, 0.6), 1) : hsv(rand(0.9, 1.0), 0.7, 1);
      fwSpawn(center, [Math.sin(v) * Math.cos(u) * sp, Math.cos(v) * sp, Math.sin(v) * Math.sin(u) * sp], col, rand(0.8, 1.5), rand(1.0, 2.2), 0.5, start);
    }
    fwCommit();
  }

  /* ================================================================== TIMELINE */
  function computeTimeline(e) {
    var s = { w0: 1, w1: 0, w2: 0, w3: 0, intro: 0, burst: 0, final: 0, core: 0, ring: 0, kick: 0,
      glowHeart: 0, glowCore: 0, glowGalaxy: 0, glowText: 0, glowFinal: 0, cam: 1, autoYaw: 0, autoPitch: 0, reveal: 0.5 };
    if (e < 0) return s;
    s.reveal = lerp(0.5, 1.0, smoothstep(0, 3.2, e));
    s.intro = smoothstep(0, 2.8, e);
    var g = smoothstep(8.0, 11.0, e);
    var h = smoothstep(13.5, 16.5, e);
    var tx = smoothstep(22.6, 25.6, e);
    var fi = smoothstep(38.0, 41.0, e);
    s.w0 = 1 - g;
    s.w1 = g * (1 - h);
    s.w2 = h * (1 - tx) + fi;
    s.w3 = tx * (1 - fi);
    s.final = fi;
    var bUp = smoothstep(22.0, 23.0, e);
    var bDown = 1 - smoothstep(23.6, 25.6, e);
    s.burst = bUp * bDown;
    s.core = smoothstep(9.4, 11.0, e) * (1 - smoothstep(13.0, 15.2, e));
    s.ring = smoothstep(8.6, 11.6, e);
    s.glowHeart = h * (1 - tx);
    s.glowGalaxy = g * (1 - h);
    s.glowText = tx * (1 - fi);
    s.glowFinal = smoothstep(39.5, 41.5, e);
    s.glowCore = s.core;
    s.cam = 1.0 + 0.32 * (1 - smoothstep(0, 4.5, e));
    s.cam *= 1.0 - 0.03 * smoothstep(24, 27, e);
    var orbitIn = smoothstep(7.5, 9.5, e) * (1 - smoothstep(22.0, 25.2, e));
    s.autoYaw = 0.33 * Math.sin((e - 8) * 0.45) * orbitIn;
    s.autoPitch = 0.10 * Math.sin((e - 8) * 0.33) * orbitIn;
    var drift = smoothstep(25.0, 27.0, e) * (1 - smoothstep(38.0, 41.0, e));
    s.autoYaw += 0.05 * Math.sin((e - 25) * 0.4) * drift;
    s.autoYaw += 0.18 * Math.sin((e - 41) * 0.28) * smoothstep(41, 44, e);
    s.autoPitch += 0.06 * Math.sin((e - 41) * 0.32) * smoothstep(41, 44, e);
    return s;
  }

  /* ================================================================== CAMERA */
  function updateCamera(e, st) {
    var aspect = W / Math.max(1, H);
    var tanHalf = cam.tanHalf;
    REF = Math.max(4.55 / (tanHalf * aspect), 8.1 / tanHalf);
    var D = REF * st.cam * state.zoom;
    var yaw = st.autoYaw + state.yawUser;
    var pitch = clamp(st.autoPitch + state.pitchUser, -0.62, 0.62);
    var ex = Math.sin(yaw) * Math.cos(pitch) * D, ey = Math.sin(pitch) * D, ez = Math.cos(yaw) * Math.cos(pitch) * D;
    cam.eye[0] = ex; cam.eye[1] = ey; cam.eye[2] = ez;
    cam.D = D; cam.yaw = yaw; cam.pitch = pitch; cam.aspect = aspect;
    m4perspective(cam.proj, 50 * Math.PI / 180, aspect, 0.1, 400);
    m4lookAt(cam.view, ex, ey, ez);
    m4mul(cam.pv, cam.proj, cam.view);
    // basis for ray picking
    var fl = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
    cam.fwd[0] = -ex / fl; cam.fwd[1] = -ey / fl; cam.fwd[2] = -ez / fl;
    // right = normalize(cross(fwd, up(0,1,0)))
    var rx = cam.fwd[2] * 1 - cam.fwd[1] * 0, ry = 0, rz = -cam.fwd[0] * 1 + 0;
    // cross(fwd, up) = (fwd.y*0 - fwd.z*1, fwd.z*0 - fwd.x*0, fwd.x*1 - fwd.y*0) = (-fwd.z, 0, fwd.x)
    rx = -cam.fwd[2]; ry = 0; rz = cam.fwd[0];
    var rl = Math.sqrt(rx * rx + rz * rz) || 1;
    cam.right[0] = rx / rl; cam.right[1] = 0; cam.right[2] = rz / rl;
    // up = cross(right, fwd)
    cam.up[0] = cam.right[1] * cam.fwd[2] - cam.right[2] * cam.fwd[1];
    cam.up[1] = cam.right[2] * cam.fwd[0] - cam.right[0] * cam.fwd[2];
    cam.up[2] = cam.right[0] * cam.fwd[1] - cam.right[1] * cam.fwd[0];
  }
  function projectPoint(x, y, z) {
    var m = cam.pv;
    var cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    var cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    var cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (Math.abs(cw) < 1e-6) cw = 1e-6;
    var nx = cx / cw, ny = cy / cw;
    return { x: (nx * 0.5 + 0.5) * W, y: (1 - (ny * 0.5 + 0.5)) * H };
  }
  function screenToWorld(x, y, out) {
    var ndcx = (x / W) * 2 - 1, ndcy = 1 - (y / H) * 2;
    var aspect = W / Math.max(1, H);
    var dx = cam.fwd[0] + cam.right[0] * ndcx * cam.tanHalf * aspect + cam.up[0] * ndcy * cam.tanHalf;
    var dy = cam.fwd[1] + cam.right[1] * ndcx * cam.tanHalf * aspect + cam.up[1] * ndcy * cam.tanHalf;
    var dz = cam.fwd[2] + cam.right[2] * ndcx * cam.tanHalf * aspect + cam.up[2] * ndcy * cam.tanHalf;
    var dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    var denom = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
    var t = Math.abs(denom) < 1e-5 ? cam.D : -(cam.eye[0] * cam.fwd[0] + cam.eye[1] * cam.fwd[1] + cam.eye[2] * cam.fwd[2]) / denom;
    if (t < 0 || t > 400) t = cam.D;
    out.x = cam.eye[0] + dx * t; out.y = cam.eye[1] + dy * t; out.z = cam.eye[2] + dz * t;
    return out;
  }

  /* ================================================================== INPUT (touch + mouse, no pointer-event dependency) */
  var ringEl = $('touchRing');
  var press = { active: false, sx: 0, sy: 0, lx: 0, ly: 0, t0: 0, moved: false, id: null, touch: false };
  var pinchState = { active: false, dist0: 0, zoom0: 1 };
  var longTimer = null, ringTimer = null, lastTouchAt = -9999;

  function pulseRing(x, y) {
    ringEl.style.left = x + 'px'; ringEl.style.top = y + 'px';
    ringEl.classList.remove('pulse', 'hold');
    void ringEl.offsetWidth;
    ringEl.classList.add('pulse');
    clearTimeout(ringTimer);
    ringTimer = setTimeout(function () { ringEl.classList.remove('pulse'); }, 700);
  }
  function setHoldRing(x, y, on) {
    if (on) { ringEl.style.left = x + 'px'; ringEl.style.top = y + 'px'; ringEl.classList.remove('pulse'); ringEl.classList.add('hold'); }
    else ringEl.classList.remove('hold');
  }
  var _heartC = { x: 0, y: 0, z: 0 }, _heartR = { x: 3.4, y: 0, z: 0 };
  var _textCorners = [{ x: -3.65, y: -0.8, z: 0 }, { x: 3.65, y: -0.8, z: 0 }, { x: 3.65, y: 0.8, z: 0 }, { x: -3.65, y: 0.8, z: 0 }];
  function inTextRect(x, y) {
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var i = 0; i < 4; i++) {
      var c = _textCorners[i];
      var p = projectPoint(c.x, c.y, c.z);
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    return x >= minX - 4 && x <= maxX + 4 && y >= minY - 6 && y <= maxY + 6;
  }
  function nearHeart(x, y) {
    var c = projectPoint(0, 0, 0), r = projectPoint(3.4, 0, 0);
    var rad = Math.sqrt((r.x - c.x) * (r.x - c.x) + (r.y - c.y) * (r.y - c.y)) * 1.08;
    return Math.sqrt((x - c.x) * (x - c.x) + (y - c.y) * (y - c.y)) <= Math.max(rad, 20);
  }
  var _tapWorld = { x: 0, y: 0, z: 0 };
  function onTap(x, y) {
    if (!state.started) return;
    state.tapCount++;
    var e = state.animTime - state.startTime;
    pulseRing(x, y);
    var st = lastTL || computeTimeline(e);
    var isText = st.w3 > 0.5 || (e > 25.6 && e < 38.2);
    var isHeart = (st.w2 > 0.45) || st.final > 0.4;
    if (isText && inTextRect(x, y)) {
      state.textBurst = 1.0;
      state.kick = Math.min(1, state.kick + 0.4);
      fireworkRing([0, 0, 0], 260, 2.2, state.animTime, 1.0);
      fireworkSparkle([0, 0, 0], 120, state.animTime);
      music.chime(880);
      return;
    }
    if (isHeart && nearHeart(x, y)) {
      state.kick = 1.0;
      fireworkSparkle([0, 0, 0], 60, state.animTime);
      music.chime(659.25);
      return;
    }
    screenToWorld(x, y, _tapWorld);
    var p = [_tapWorld.x, _tapWorld.y, _tapWorld.z];
    fireworkRing(p, 220, 2.0, state.animTime, 0.9);
    fireworkSparkle(p, 80, state.animTime);
    state.kick = Math.min(1, state.kick + 0.25);
    music.chime(523.25);
  }
  function pressStart(x, y, isTouch, id) {
    if (state.ctxLost) return;
    press.active = true; press.moved = false; press.touch = !!isTouch; press.id = id || null;
    press.sx = press.lx = x; press.sy = press.ly = y; press.t0 = now();
    clearTimeout(longTimer);
    longTimer = setTimeout(function () {
      if (press.active && !press.moved && !pinchState.active) {
        state.attract.active = true;
        state.attract.x = press.lx; state.attract.y = press.ly;
        setHoldRing(press.lx, press.ly, true);
        screenToWorld(press.lx, press.ly, state.attract.target);
      }
    }, 420);
  }
  function pressMove(x, y) {
    if (!press.active) return;
    var dx = x - press.lx, dy = y - press.ly;
    if (!press.moved && Math.sqrt((x - press.sx) * (x - press.sx) + (y - press.sy) * (y - press.sy)) > 9) {
      if (!state.attract.active) { press.moved = true; clearTimeout(longTimer); }
    }
    if (state.attract.active) {
      state.attract.x = x; state.attract.y = y;
      screenToWorld(x, y, state.attract.target);
      ringEl.style.left = x + 'px'; ringEl.style.top = y + 'px';
      press.lx = x; press.ly = y;
      return;
    }
    if (press.moved) {
      state.yawUser -= dx * 0.0036;
      state.pitchUser = clamp(state.pitchUser + dy * 0.0030, -0.55, 0.55);
    }
    press.lx = x; press.ly = y;
  }
  function pressEnd(x, y, canceled) {
    clearTimeout(longTimer);
    if (!press.active) return;
    press.active = false;
    if (state.attract.active) {
      state.attract.active = false; setHoldRing(0, 0, false);
    } else if (!press.moved && !canceled && (now() - press.t0) < 420) {
      onTap((x === undefined ? press.lx : x), (y === undefined ? press.ly : y));
    }
  }
  function pinchBegin(a, b) {
    clearTimeout(longTimer);
    if (state.attract.active) { state.attract.active = false; setHoldRing(0, 0, false); }
    press.active = false;
    pinchState.active = true;
    pinchState.dist0 = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
    pinchState.zoom0 = state.zoom;
  }
  function pinchUpdate(a, b) {
    if (!pinchState.active) return;
    var d = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
    if (pinchState.dist0 > 0 && d > 0) state.zoom = clamp(pinchState.zoom0 * d / pinchState.dist0, 0.58, 1.65);
  }
  function pinchEnd() { pinchState.active = false; }

  canvas.addEventListener('touchstart', function (e) {
    e.preventDefault();
    lastTouchAt = now();
    if (e.touches.length === 1) {
      pinchEnd();
      var t = e.touches[0];
      pressStart(t.clientX, t.clientY, true, t.identifier);
    } else if (e.touches.length >= 2) {
      pinchBegin({ x: e.touches[0].clientX, y: e.touches[0].clientY },
                 { x: e.touches[1].clientX, y: e.touches[1].clientY });
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', function (e) {
    e.preventDefault();
    lastTouchAt = now();
    if (e.touches.length === 1) {
      pressMove(e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches.length >= 2) {
      pinchUpdate({ x: e.touches[0].clientX, y: e.touches[0].clientY },
                  { x: e.touches[1].clientX, y: e.touches[1].clientY });
    }
  }, { passive: false });
  function onTouchFinish(e) {
    lastTouchAt = now();
    var t = e.changedTouches && e.changedTouches[0];
    if (e.touches.length === 0) {
      var wasPinch = pinchState.active;
      pinchEnd();
      if (wasPinch) { press.active = false; clearTimeout(longTimer); return; }
      pressEnd(t ? t.clientX : undefined, t ? t.clientY : undefined, false);
    } else if (e.touches.length === 1) {
      pinchEnd();
      var t2 = e.touches[0];
      pressStart(t2.clientX, t2.clientY, true, t2.identifier);
    }
  }
  canvas.addEventListener('touchend', function (e) { e.preventDefault(); onTouchFinish(e); }, { passive: false });
  canvas.addEventListener('touchcancel', function (e) { e.preventDefault(); onTouchFinish(e); }, { passive: false });

  if (window.PointerEvent) {
    // Pointer Events: fallback for pen + desktop browsers (touch is handled by Touch Events above)
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      pressStart(e.clientX, e.clientY, false, e.pointerId || 'pointer');
    }, { passive: false });
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      if (press.active && !press.touch) pressMove(e.clientX, e.clientY);
    }, { passive: true });
    function pointerFinish(e) {
      if (e.pointerType === 'touch') return;
      if (press.active && !press.touch) pressEnd(e.clientX, e.clientY, false);
    }
    window.addEventListener('pointerup', pointerFinish, { passive: true });
    window.addEventListener('pointercancel', pointerFinish, { passive: true });
  } else {
    // legacy: mouse events only
    canvas.addEventListener('mousedown', function (e) {
      if (now() - lastTouchAt < 900) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      e.preventDefault();
      pressStart(e.clientX, e.clientY, false, 'mouse');
    });
    window.addEventListener('mousemove', function (e) {
      if (press.active && !press.touch) pressMove(e.clientX, e.clientY);
    }, { passive: true });
    window.addEventListener('mouseup', function (e) {
      if (press.active && !press.touch) pressEnd(e.clientX, e.clientY, false);
    }, { passive: true });
  }
  window.addEventListener('wheel', function (e) {
    state.zoom = clamp(state.zoom * (1 + Math.sign(e.deltaY) * 0.06), 0.58, 1.65);
    e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', function (e) { if (e.target === canvas) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', function (e) { e.preventDefault(); }, { passive: false });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ================================================================== MUSIC (WebAudio ambient, no external assets) */
  function DreamMusic() {
    this.ctx = null; this.master = null; this.on = false; this.vol = 0.62; this.timer = null; this.chordIdx = 0; this.extraTimer = null;
    this.CHORDS = [
      [110.00, 277.18, 329.63, 415.30],
      [92.50, 220.00, 277.18, 329.63],
      [146.83, 369.99, 440.00, 554.37],
      [164.81, 415.30, 493.88, 554.37]
    ];
    this.SCALE = [440.00, 493.88, 554.37, 659.25, 739.99, 880.00, 987.77, 1108.73, 1318.51];
    this.HIGH = [1760.0, 2217.46, 2637.02, 3520.0];
  }
  DreamMusic.prototype.init = function () {
    if (this.ctx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 24; comp.ratio.value = 3.5; comp.attack.value = 0.02; comp.release.value = 0.4;
    comp.connect(this.master); this.bus = comp;
    this.dry = ctx.createGain(); this.dry.gain.value = 0.78; this.dry.connect(comp);
    this.rev = ctx.createConvolver(); this.rev.buffer = this.makeIR(3.6, 2.6);
    this.wetIn = ctx.createGain(); this.wetIn.gain.value = 1; this.wetIn.connect(this.rev);
    var wetG = ctx.createGain(); wetG.gain.value = 0.62; this.rev.connect(wetG); wetG.connect(comp);
  };
  DreamMusic.prototype.makeIR = function (dur, decay) {
    var ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(sr * dur);
    var buf = ctx.createBuffer(2, len, sr);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        var t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < sr * 0.006 ? i / (sr * 0.006) : 1);
      }
    }
    return buf;
  };
  DreamMusic.prototype.voice = function (o) {
    var ctx = this.ctx, t = o.t;
    var osc = ctx.createOscillator(); osc.type = o.type || 'sine'; osc.frequency.value = o.freq;
    if (o.detune) osc.detune.value = o.detune;
    var node = osc;
    if (o.lp) {
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || 0.6;
      node.connect(f); node = f;
    }
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.peak), t + o.a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    node.connect(g);
    g.connect(this.dry);
    if (o.wet) { var w = ctx.createGain(); w.gain.value = o.wet; g.connect(w); w.connect(this.wetIn); }
    osc.start(t); osc.stop(t + o.dur + 0.15);
  };
  DreamMusic.prototype.chord = function (t) {
    var ch = this.CHORDS[this.chordIdx++ % this.CHORDS.length];
    for (var i = 0; i < ch.length; i++) {
      this.voice({ t: t + i * 0.06, freq: ch[i], type: 'sawtooth', lp: 560 + i * 90, q: 0.7, peak: 0.030, a: 2.8, dur: 12.5, wet: 0.75 });
      this.voice({ t: t + i * 0.09, freq: ch[i] * 2, type: 'sine', peak: 0.017, a: 3.5, dur: 12.0, wet: 1.0 });
    }
    this.voice({ t: t, freq: ch[0] * 0.5, type: 'sine', peak: 0.055, a: 2.2, dur: 12.0, wet: 0.2 });
    this.voice({ t: t + 0.4, freq: ch[2] * 1.5, type: 'sine', peak: 0.012, a: 4.0, dur: 11.0, wet: 1.0 });
  };
  DreamMusic.prototype.note = function (t) {
    var f = this.SCALE[Math.floor(Math.random() * this.SCALE.length)];
    if (Math.random() < 0.22) f *= 0.5;
    this.voice({ t: t, freq: f, type: 'sine', peak: 0.085, a: 0.012, dur: 2.8, wet: 1.0 });
    this.voice({ t: t, freq: f * 2, type: 'sine', peak: 0.026, a: 0.008, dur: 1.5, wet: 1.0 });
    if (Math.random() < 0.3) this.voice({ t: t, freq: f * 3, type: 'sine', peak: 0.010, a: 0.006, dur: 0.9, wet: 1.0 });
  };
  DreamMusic.prototype.shimmer = function (t) {
    var f = this.HIGH[Math.floor(Math.random() * this.HIGH.length)];
    this.voice({ t: t, freq: f, type: 'sine', peak: 0.013, a: 0.09, dur: 1.3, wet: 1.2 });
  };
  DreamMusic.prototype.tick = function () {
    if (!this.on || !this.ctx) return;
    var n = this.ctx.currentTime;
    while (this.nextChord < n + 0.9) { this.chord(this.nextChord); this.nextChord += 9.0; }
    while (this.nextNote < n + 0.7) { this.note(this.nextNote); this.nextNote += 0.8 + Math.random() * 1.0; }
    while (this.nextShimmer < n + 0.7) { this.shimmer(this.nextShimmer); this.nextShimmer += 0.32 + Math.random() * 0.12; }
  };
  DreamMusic.prototype.start = function () {
    this.init(); if (!this.ctx) return;
    var ctx = this.ctx;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { } }
    if (this.on) return;
    this.on = true;
    var n = ctx.currentTime;
    this.nextChord = n + 0.08; this.nextNote = n + 0.7; this.nextShimmer = n + 1.2; this.chordIdx = 0;
    this.master.gain.cancelScheduledValues(n); this.master.gain.setTargetAtTime(this.vol * 0.85, n, 0.9);
    var self = this;
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(function () { self.tick(); }, 300);
    this.tick();
  };
  DreamMusic.prototype.stop = function () {
    if (!this.ctx || !this.on) return;
    this.on = false; clearInterval(this.timer); this.timer = null;
    var n = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(n); this.master.gain.setTargetAtTime(0, n, 0.25);
  };
  DreamMusic.prototype.poke = function () {
    if (this.on && this.ctx && this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { } }
  };
  DreamMusic.prototype.setVolume = function (v) {
    this.vol = v;
    if (this.on && this.ctx) { var n = this.ctx.currentTime; this.master.gain.setTargetAtTime(v * 0.85, n, 0.1); }
  };
  DreamMusic.prototype.chime = function (f) {
    if (!this.ctx || !this.on) return;
    var t = this.ctx.currentTime;
    this.voice({ t: t, freq: f, type: 'sine', peak: 0.10, a: 0.008, dur: 1.8, wet: 1.2 });
    this.voice({ t: t, freq: f * 2, type: 'sine', peak: 0.035, a: 0.006, dur: 1.0, wet: 1.2 });
    this.voice({ t: t + 0.07, freq: f * 1.5, type: 'sine', peak: 0.05, a: 0.008, dur: 1.4, wet: 1.2 });
  };
  var music = new DreamMusic();
  // any first gesture can also unlock / resume a suspended AudioContext (WeChat autoplay policy)
  function audioPoke() { music.poke(); }
  document.addEventListener('touchstart', audioPoke, { passive: true });
  document.addEventListener('pointerdown', audioPoke, { passive: true });
  document.addEventListener('mousedown', audioPoke, { passive: true });

  /* ================================================================== UI */
  var el = {
    cover: $('cover'), startBtn: $('startBtn'), musicBtn: $('musicBtn'), replayBtn: $('replayBtn'), fsBtn: $('fsBtn'), vol: $('vol'),
    ln1: $('ln1'), ln2: $('ln2'), ln3: $('ln3'), ln4: $('ln4'), finalText: $('finalText'), finalBack: $('finalBack'),
    hints: $('hints'), ctxNote: $('ctxNote'), toast: $('toast')
  };
  function setClass(node, cls, on) { if (!node) return; if (on) node.classList.add(cls); else node.classList.remove(cls); }
  var toastTimer = null;
  function showToast(msg, ms) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, ms || 3400);
  }
  function fsSupported() {
    var e = document.documentElement;
    return !!(e.requestFullscreen || e.webkitRequestFullscreen || e.webkitRequestFullScreen || e.mozRequestFullScreen || e.msRequestFullscreen);
  }
  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || document.mozFullScreenElement || document.msFullscreenElement);
  }
  function updateFsBtn() {
    setClass(el.fsBtn, 'on', isFullscreen());
    if (el.fsBtn) el.fsBtn.title = isFullscreen() ? '退出全屏' : '全屏';
  }
  function toggleFullscreen() {
    if (isFullscreen()) {
      var ex = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen || document.mozCancelFullScreen || document.msExitFullscreen;
      if (ex) { try { ex.call(document); } catch (e) { } }
      return;
    }
    if (!fsSupported()) {
      showToast('当前微信 / 浏览器不支持网页全屏，可横屏或上滑隐藏地址栏获得更大画面');
      return;
    }
    var e2 = document.documentElement;
    var fn = e2.requestFullscreen || e2.webkitRequestFullscreen || e2.webkitRequestFullScreen || e2.mozRequestFullScreen || e2.msRequestFullscreen;
    try {
      var r = fn.call(e2);
      if (r && r.then) r.then(updateFsBtn, function () { showToast('未能进入全屏，可以横屏试试～'); });
    } catch (err) { showToast('未能进入全屏，可以横屏试试～'); }
    setTimeout(updateFsBtn, 350);
  }
  ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(function (ev) {
    document.addEventListener(ev, updateFsBtn);
  });
  function updateMusicBtn() {
    setClass(el.musicBtn, 'on', state.musicOn);
    el.musicBtn.textContent = state.musicOn ? '♫' : '♪';
  }
  function onStart(isAuto) {
    if (state.started) return;
    state.started = true; state.startTime = state.animTime;
    el.cover.classList.add('hide');
    el.cover.style.pointerEvents = 'none';
    el.replayBtn.classList.remove('hide');
    state.lines.cover = false;
    if (!isAuto) {
      state.musicOn = true;
      try { music.start(); } catch (e) { }
      updateMusicBtn();
    }
  }
  function restart() {
    if (!state.started) { onStart(false); return; }
    state.startTime = state.animTime;
    updateFsBtn();
    state.kick = 0; state.textBurst = 0;
    state.yawUser = 0; state.pitchUser = 0; state.zoom = 1;
    state.attract.active = false; state.attract.amt = 0;
    fwClear();
    state.fwNext = 38.6; state.fwSparkNext = 16.6; state.fwStep = 0;
    ['ln1', 'ln2', 'ln3', 'ln4'].forEach(function (k) { state.lines[k] = false; el[k].classList.remove('show'); });
    state.lines.final = false; el.finalText.classList.remove('show'); el.finalBack.classList.remove('show');
    state.lines.hints = false; el.hints.classList.remove('show');
    pulseRing(W / 2, H / 2);
    music.chime(523.25);
  }
  function bindTap(node, fn) {
    if (!node) return;
    var last = -9999;
    function go(e) {
      var t = now();
      if (t - last < 240) return;
      last = t;
      fn(e);
    }
    node.addEventListener('click', go);
    node.addEventListener('touchend', function (e) { e.preventDefault(); e.stopPropagation(); go(e); }, { passive: false });
    node.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
  }
  bindTap(el.startBtn, function () { onStart(false); });
  bindTap(el.cover, function () { onStart(false); });
  function startFallback(e) {
    if (state.started) return;
    var t = e.target;
    if (t && t.closest && t.closest('#topbar')) return;
    onStart(false);
  }
  document.addEventListener('click', startFallback);
  document.addEventListener('touchend', function (e) {
    if (state.started) return;
    var t = e.target;
    if (t && t.closest && t.closest('#topbar')) return;
    e.preventDefault();
    startFallback(e);
  }, { passive: false });
  bindTap(el.musicBtn, function () {
    state.musicOn = !state.musicOn;
    if (state.musicOn) { try { music.start(); } catch (e) { } } else { try { music.stop(); } catch (e) { } }
    updateMusicBtn();
  });
  bindTap(el.replayBtn, restart);
  bindTap(el.fsBtn, toggleFullscreen);
  el.vol.addEventListener('input', function () {
    music.setVolume(clamp(parseInt(el.vol.value, 10) / 100, 0, 1));
  });
  el.vol.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
  el.vol.addEventListener('touchend', function (e) { e.stopPropagation(); }, { passive: true });

  /* ================================================================== RESIZE */
  function resize() {
    var w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    W = w; H = h;
    var dpr = Math.min(window.devicePixelRatio || 1, state.dprCap);
    DPR = dpr;
    var cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    if (gl) ensureRTs();
  }

  /* ================================================================== TIMELINE APPLY */
  var lastTL = null;
  function applyTimeline(e, st) {
    var show1 = e >= 1.6 && e <= 4.3;
    var show2 = e >= 5.0 && e <= 7.6;
    var show3 = e >= 26.8 && e <= 31.0;
    var show4 = e >= 31.8 && e <= 36.6;
    var showFinal = e >= 40.6;
    var showHints = e >= 2.6 && e <= 11.0;
    function toggle(key, on, node) {
      if (state.lines[key] !== on) { state.lines[key] = on; setClass(node, 'show', on); }
    }
    toggle('ln1', show1, el.ln1);
    toggle('ln2', show2, el.ln2);
    toggle('ln3', show3, el.ln3);
    toggle('ln4', show4, el.ln4);
    toggle('final', showFinal, el.finalText);
    toggle('hints', showHints, el.hints);
    setClass(el.finalBack, 'show', showFinal);
  }

  /* ================================================================== RENDER LOOP */
  var lastNow = now();
  var fpsFrames = 0, fpsTime = 0;
  state.animTime = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (state.paused || !gl || state.ctxLost) { lastNow = ts || now(); return; }
    var dt = Math.min(0.05, Math.max(0.001, ((ts || now()) - lastNow) / 1000));
    lastNow = ts || now();
    state.animTime += dt;
    state.animTime %= 1e6;
    step(dt);
  }
  function step(dt) {
    var time = state.animTime;
    var e = state.started ? (time - state.startTime) : -1;
    var st = computeTimeline(e);
    lastTL = st;
    updateCamera(e, st);
    applyTimeline(e, st);
    state.kick = Math.max(0, state.kick - dt * 2.4);
    state.textBurst = Math.max(0, state.textBurst - dt * 0.85);
    var att = state.attract.active ? 1 : 0;
    state.attract.amt += (att - state.attract.amt) * Math.min(1, dt * 6);
    if (state.started) scheduleFireworks(e, time);
    drawFrame(st, time, e);
    updateFps(dt);
  }
  function scheduleFireworks(e, time) {
    if (e > 22.02 && state.fwStep === 0) {
      state.fwStep = 1;
      fireworkRing([0, 0, 0], 320, 2.6, time, 1.0);
      fireworkWaterfall([0, 3.2, 0], 160, time);
    }
    if (e > 16.6 && e < 21.8) {
      if (e >= state.fwSparkNext) {
        state.fwSparkNext = e + rand(0.55, 0.95);
        var a = rand(0, TAU), r = rand(2.2, 3.6);
        fireworkSparkle([Math.cos(a) * r, Math.sin(a) * r + 0.2, rand(-0.8, 0.8)], 26, time);
      }
    }
    if (e > 38.4) {
      while (e >= state.fwNext) {
        state.fwNext += rand(0.85, 1.35);
        spawnRandomFirework(time, e);
      }
    }
  }
  function spawnRandomFirework(time, e) {
    var type = (state.fwStep++) % 3;
    var big = Math.random() < 0.22;
    var scale = big ? 1.25 : 1.0;
    var ox = rand(-2.2, 2.2), oy = rand(-1.4, 2.4), oz = rand(-2.0, 1.6);
    if (type === 0) fireworkRing([ox, oy, oz], big ? 420 : 300, rand(2.4, 3.2), time, scale);
    else if (type === 1) fireworkHeart([ox, oy, oz], big ? 420 : 300, rand(2.2, 2.9), time, scale);
    else {
      fireworkWaterfall([ox, oy + 1.6, oz], big ? 260 : 180, time);
      if (Math.random() < 0.6) fireworkRing([ox, oy, oz], 180, 2.2, time, 0.8);
    }
  }

  /* ------------------------------------------------------------------ draw helpers (raw WebGL) */
  function additive(on) {
    if (on) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
    else gl.disable(gl.BLEND);
  }
  function drawFull(p, tex, mul) {
    gl.useProgram(p.p);
    bindA(p, 'aPos', R.buf.quadPos, 2);
    bindA(p, 'aUv', R.buf.quadUv, 2);
    uTex(p, 'uTex', tex);
    uf(p, 'uMul', mul);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function setCommon(p, time, timeVal) {
    uf(p, 'uTime', timeVal);
    uf(p, 'uPixelRatio', DPR);
    uf(p, 'uRefDist', REF);
    um4(p, 'uPV', cam.pv);
    um4(p, 'uV', cam.view);
  }
  function drawPointsMain(st, time) {
    var p = R.prog.main, b = R.buf.main;
    gl.useProgram(p.p);
    setCommon(p, null, time);
    uf(p, 'uIntro', st.intro); uf(p, 'uBurst', Math.min(1.6, st.burst + state.textBurst * 0.85));
    uf(p, 'uKick', state.kick); uf(p, 'uFinal', st.final);
    uf(p, 'uW0', st.w0); uf(p, 'uW1', st.w1); uf(p, 'uW2', st.w2); uf(p, 'uW3', st.w3);
    uf(p, 'uAttract', state.attract.amt); uf(p, 'uAttractRadius', 2.6);
    var at = state.attract.target;
    u3(p, 'uAttractPos', at.x, at.y, at.z);
    uf(p, 'uSizeBoost', state.trail ? 1.0 : 1.35);
    uf(p, 'uBright', state.trail ? 0.17 : 0.85);
    uf(p, 'uW2', st.w2);
    bindA(p, 'aPos', b.aPos, 3); bindA(p, 'aP1', b.aP1, 3); bindA(p, 'aP2', b.aP2, 3); bindA(p, 'aP3', b.aP3, 3);
    bindA(p, 'aC1', b.aC1, 3); bindA(p, 'aC2', b.aC2, 3); bindA(p, 'aC3', b.aC3, 3); bindA(p, 'aRnd', b.aRnd, 4);
    gl.drawArrays(gl.POINTS, 0, state.drawMain);
  }
  function drawPointsStars(time, st) {
    var p = R.prog.stars, b = R.buf.stars;
    gl.useProgram(p.p); setCommon(p, null, time);
    uf(p, 'uOpacity', lerp(0.6, 1.0, st.reveal));
    bindA(p, 'aPos', b.aPos, 3); bindA(p, 'aColor', b.aColor, 3); bindA(p, 'aSize', b.aSize, 1); bindA(p, 'aPhase', b.aPhase, 1);
    gl.drawArrays(gl.POINTS, 0, starsArr.n);
  }
  function drawPointsDust(time, st) {
    var p = R.prog.dust, b = R.buf.dust;
    gl.useProgram(p.p); setCommon(p, null, time);
    uf(p, 'uOpacity', lerp(0.25, 0.85, st.reveal));
    bindA(p, 'aPos', b.aPos, 3); bindA(p, 'aColor', b.aColor, 3); bindA(p, 'aSize', b.aSize, 1); bindA(p, 'aSeed', b.aSeed, 1);
    gl.drawArrays(gl.POINTS, 0, dustArr.n);
  }
  function drawPointsRing(st, time) {
    var p = R.prog.ring, b = R.buf.ring;
    gl.useProgram(p.p); setCommon(p, null, time);
    uf(p, 'uOpacity', st.ring * (0.85 + 0.15 * Math.sin(time * 0.8)));
    uf(p, 'uKick', state.kick);
    uf(p, 'uBright', state.trail ? 0.20 : 0.7);
    bindA(p, 'aRing', b.aRing, 4); bindA(p, 'aAngle', b.aAngle, 1); bindA(p, 'aColor', b.aColor, 3); bindA(p, 'aSize', b.aSize, 1); bindA(p, 'aSeed', b.aSeed, 1);
    gl.drawArrays(gl.POINTS, 0, state.drawRings);
  }
  function drawPointsCore(st, time) {
    var p = R.prog.core, b = R.buf.core;
    gl.useProgram(p.p); setCommon(p, null, time);
    uf(p, 'uOpacity', st.core); uf(p, 'uKick', state.kick);
    uf(p, 'uBright', state.trail ? 0.28 : 0.9);
    bindA(p, 'aPos', b.aPos, 3); bindA(p, 'aColor', b.aColor, 3); bindA(p, 'aSize', b.aSize, 1); bindA(p, 'aSeed', b.aSeed, 1);
    gl.drawArrays(gl.POINTS, 0, coreArr.n);
  }
  function drawPointsFw(time) {
    var p = R.prog.fw, b = R.buf.fw;
    gl.useProgram(p.p); setCommon(p, null, time);
    uf(p, 'uBright', state.trail ? 0.34 : 1.0);
    bindA(p, 'aOrigin', b.aOrigin, 3); bindA(p, 'aVel', b.aVel, 3); bindA(p, 'aColor', b.aColor, 3);
    bindA(p, 'aStart', b.aStart, 1); bindA(p, 'aLife', b.aLife, 1); bindA(p, 'aSize', b.aSize, 1); bindA(p, 'aGrav', b.aGrav, 1);
    gl.drawArrays(gl.POINTS, 0, state.drawFw);
  }
  function drawGlow(p, opacity, size, col, camD) {
    if (opacity <= 0.003) return;
    var center = projectPoint(0, 0, 0);
    var ndcx = center.x / W * 2 - 1;
    var ndcy = 1 - center.y / H * 2;
    // half-size in NDC: world size at distance cam.D
    var halfY = (size * 0.5) * (1 / cam.tanHalf) / Math.max(0.1, camD);
    var halfX = halfY * (H / Math.max(1, W));
    gl.useProgram(p.p);
    bindA(p, 'aPos', R.buf.quadPos, 2);
    u2(p, 'uCenter', ndcx, ndcy);
    u2(p, 'uHalf', halfX, halfY);
    u3(p, 'uColor', col[0], col[1], col[2]);
    uf(p, 'uOpacity', opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function drawWorld(st, time, e) {
    // glow sprites (additive, in-screen quads rendered after points? additive order irrelevant)
    var D = cam.D;
    var flash = smoothstep(21.95, 22.25, e) * (1 - smoothstep(22.4, 23.4, e));
    // galaxy violet glow
    drawGlow(R.prog.glow, st.glowGalaxy * 0.11, 8.2 + Math.sin(time * 0.8) * 0.3, [0.55, 0.42, 1.0], D);
    drawGlow(R.prog.glow, st.glowCore * 0.42, 4.0 + Math.sin(time * 2.0) * 0.25 + state.kick * 0.6, [1.0, 0.55, 0.82], D);
    drawGlow(R.prog.glow, st.glowHeart * 0.065, 8.0 + Math.sin(time * 1.8) * 0.35 + state.kick * 0.8, [1.0, 0.5, 0.78], D);
    drawGlow(R.prog.glow, st.glowText * 0.075, 9.2 + Math.sin(time * 1.4) * 0.25, [1.0, 0.82, 0.55], D);
    drawGlow(R.prog.glow, st.glowFinal * 0.11, 9.8 + Math.sin(time * 1.7) * 0.35 + state.kick * 0.8, [1.0, 0.55, 0.8], D);
    drawGlow(R.prog.glow, flash * 0.16, 7.0 + flash * 2.5, [1.0, 0.7, 0.9], D);
    // points
    drawPointsMain(st, time);
    drawPointsRing(st, time);
    drawPointsCore(st, time);
    drawPointsFw(time);
  }
  function drawFrame(st, time, e) {
    if (!gl) return;
    // 1. nebula into low-res RT
    bindRT(R.rt.bg);
    gl.disable(gl.BLEND);
    clearRT();
    gl.useProgram(R.prog.bg.p);
    bindA(R.prog.bg, 'aPos', R.buf.quadPos, 2);
    bindA(R.prog.bg, 'aUv', R.buf.quadUv, 2);
    uf(R.prog.bg, 'uTime', time);
    uf(R.prog.bg, 'uReveal', st.reveal);
    u2(R.prog.bg, 'uRes', R.rt.bg.w, R.rt.bg.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (state.trail) {
      // 2. fade prev trail into A, then draw world additively
      bindRT(R.rt.trailA);
      gl.disable(gl.BLEND);
      drawFull(R.prog.tex, R.rt.trailB.tex, Q.fade);
      additive(true);
      drawWorld(st, time, e);
      // 3. composite to screen
      bindRT(null);
      gl.disable(gl.BLEND);
      clearRT();
      drawFull(R.prog.tex, R.rt.bg.tex, 1.0);
      additive(true);
      drawPointsStars(time, st);
      drawPointsDust(time, st);
      drawFull(R.prog.tex, R.rt.trailA.tex, 1.0);
      additive(false);
      var tmp = R.rt.trailA; R.rt.trailA = R.rt.trailB; R.rt.trailB = tmp;
    } else {
      bindRT(null);
      gl.disable(gl.BLEND);
      clearRT();
      drawFull(R.prog.tex, R.rt.bg.tex, 1.0);
      additive(true);
      drawPointsStars(time, st);
      drawPointsDust(time, st);
      drawWorld(st, time, e);
      additive(false);
    }
  }
  function updateFps(dt) {
    fpsFrames++; fpsTime += dt;
    if (fpsTime >= 1.2) {
      var fps = fpsFrames / fpsTime;
      state.fps = fps;
      fpsFrames = 0; fpsTime = 0;
      if (state.started && fps < 24 && state.healthDown < 2 && state.quality !== 'low') {
        state.healthDown++;
        degrade();
      }
    }
  }
  function degrade() {
    if (state.healthDown === 1) {
      state.trail = false;
      state.dprCap = Math.min(state.dprCap, 1.25);
      state.drawMain = Math.round(Q.main * 0.7);
      state.drawRings = Math.round(Q.rings * 0.7);
      state.drawFw = Math.round(Q.fireworks * 0.7);
    } else {
      state.dprCap = 1.0;
      state.drawMain = Math.round(Q.main * 0.45);
      state.drawRings = Math.round(Q.rings * 0.45);
      state.drawFw = Math.round(Q.fireworks * 0.45);
    }
    resize();
  }

  /* ================================================================== visibility / context loss */
  document.addEventListener('visibilitychange', function () {
    state.paused = document.hidden;
    lastNow = now();
    if (document.hidden) {
      if (music && music.on && music.ctx && music.ctx.state === 'running') {
        try { music.ctx.suspend(); music.suspendedByHide = true; } catch (e) { }
      }
    } else {
      fpsFrames = 0; fpsTime = 0;
      if (music && music.on && music.ctx && music.suspendedByHide) {
        music.suspendedByHide = false;
        try { music.ctx.resume(); } catch (e) { }
      }
    }
  });
  window.addEventListener('pageshow', function () { lastNow = now(); fpsFrames = 0; fpsTime = 0; });
  canvas.addEventListener('webglcontextlost', function (ev) {
    ev.preventDefault();
    state.ctxLost = true;
    el.ctxNote.classList.add('show');
  }, false);
  canvas.addEventListener('webglcontextrestored', function () {
    try {
      R.buf = {};
      R.rt.bg = null; R.rt.trailA = null; R.rt.trailB = null;
      R.bgW = 0; R.bgH = 0; R.trailW = 0; R.trailH = 0;
      buildPrograms();
      uploadBuffers();
      ensureRTs();
      uploadFw();
      bindRT(null);
      state.ctxLost = false;
      el.ctxNote.classList.remove('show');
      resize();
    } catch (e) {
      if (window.console) console.warn('context restore failed', e);
    }
  }, false);

  /* ================================================================== debug api & boot */
  window.__BABY = {
    get state() { return state; },
    get tl() { return lastTL; },
    start: function () { onStart(false); },
    startSilent: function () { onStart(true); },
    jump: function (t) { onStart(true); state.startTime = state.animTime - t; },
    tap: function (x, y) { onTap(x, y); },
    restart: restart,
    resetInteract: function () { state.yawUser = 0; state.pitchUser = 0; state.zoom = 1; state.kick = 0; state.textBurst = 0; state.attract.active = false; state.attract.amt = 0; fwClear(); },
    toggleFullscreen: toggleFullscreen,
    toast: showToast,
    music: music
  };

  function boot() {
    if (!initGL()) { fail('当前浏览器不支持 WebGL，请升级微信或系统浏览器后再试。'); hideLoader(); return; }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    quadPos = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    quadUv = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    buildAllData();
    if (!buildPrograms()) { fail('图形初始化失败，请刷新重试。'); hideLoader(); return; }
    uploadBuffers();
    resize();
    ensureRTs();
    bindRT(null);
    state.startTime = state.animTime;
    var t = parseFloat(qs('t') || '');
    if (!isNaN(t) && t >= 0) {
      state.started = true; state.startTime = state.animTime - t;
      el.cover.classList.add('hide'); el.cover.style.pointerEvents = 'none'; el.replayBtn.classList.remove('hide'); state.lines.cover = false;
    }
    requestAnimationFrame(frame);
  }
  function hideLoader() {
    var ld = $('loading'); if (ld) ld.classList.add('hide');
    state.ready = true;
  }
  setTimeout(function () {
    try {
      boot();
      hideLoader();
    } catch (err) {
      fail('初始化失败：' + (err && err.message ? err.message : err));
      hideLoader();
    }
  }, 30);
})();
