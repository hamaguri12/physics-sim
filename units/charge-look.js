import * as THREE from 'three';

// ===== 粒と部品の明るい見た目（静電気の家族にそろえる。2026-09-30）=====
// 本人「Na とガラス棒と布と帯電ガラス棒で出てくるオブジェクトの見た目を、今の私たちの中での流行に合わせてください。今基本的に色が暗いので明るくしてほしい」。
// 使うのは sodium-atom-model.js（Na）・charging-simulation.js（ガラス棒と布）・rotating-charged-rod.js（帯電ガラス棒）。
//
// 電荷の粒は、家族（置いた電荷・導体の電荷・電場・電位・静電遮蔽）と同じ塗り方：光源に左右されず、カメラの側から柔らかい光を受けたように見える球。
// 色も家族と同じ（正 0xff5500・負 0x0066ff。new THREE.Color(hex) で入れるので、置いた電荷とまったく同じ色に出る）。
// 中性子は電気を持たないので灰（電位の 0 V を灰で描くのと同じ考え）。
// ＋・− の印は、球のうちカメラに向いた所に描く（どの向きから見ても正面に出る。ほかの粒の陰に回った粒の印は、その粒と一緒に隠れる）。
// 大きさの割合は、置いた電荷の ＋ の札（makeCrossTexture）と同じ：横の腕 0.74・縦の腕 0.645・太さ 0.128／0.152（球の半径を 1 として）。
// 小さな粒でも印が消えないよう、線の太さは画面で 2 画素ほどより細くしない。
//
// 布と回転台は光で塗る材質のまま（上から光が当たる陰影を残す）、同じ色で自分でも光らせて持ち上げる。
// three.js r164 の光の単位では、光で塗る材質は色の値の 3〜7 割の明るさにしか出ない（前の Na・ガラス棒・布・回転台が暗かったのは、これと濃い色のため）

export const CHARGE_COLORS = { proton: 0xff5500, electron: 0x0066ff };

const VERT = `
  varying vec3 vNormalView;
  varying vec3 vCenterDir;
  void main() {
    vNormalView = normalize(normalMatrix * normal);
    vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vCenterDir = normalize(-c.xyz);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = `
  uniform vec3 baseColor;
  uniform float signKind;   // 0 印なし・1 ＋・-1 −
  varying vec3 vNormalView;
  varying vec3 vCenterDir;
  // 帯（along 方向に半分の長さ halfLen、across 方向に半分の太さ halfW）。縁は 1 画素ぶんぼかす
  float bandMask(float along, float across, float halfLen, float halfW, float fw) {
    float w = max(halfW, fw);
    return (1.0 - smoothstep(w - fw, w + fw, abs(across))) * (1.0 - smoothstep(halfLen - fw, halfLen + fw, abs(along)));
  }
  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = vec3(0.0, 0.0, 1.0);
    // ここから下の陰影は、家族の makeShadedSphereMaterial と同じ式
    float ndotv = max(dot(N, V), 0.0);
    float shade = pow(ndotv, 0.55);
    vec3 dark   = baseColor * 0.85;
    vec3 bright = mix(baseColor, vec3(1.0), 0.12);
    vec3 color  = mix(dark, bright, shade);
    vec3 L = normalize(vec3(-0.55, 0.65, 0.55));
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 32.0);
    color += vec3(1.0) * spec * 0.85;
    float fresnel = pow(1.0 - ndotv, 3.0);
    color += baseColor * fresnel * 0.3;
    // ＋・− の印：球の中心からカメラへ向かう向き d のまわりに、画面の横 r・縦 u を取り、法線をその 2 つに写した所で描く
    if (signKind != 0.0) {
      vec3 d = normalize(vCenterDir);
      vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), d));
      vec3 u = cross(d, r);
      float mx = dot(N, r), my = dot(N, u);
      float fw = max(fwidth(mx), fwidth(my));
      float m = bandMask(mx, my, 0.74, 0.064, fw);
      if (signKind > 0.0) m = max(m, bandMask(my, mx, 0.645, 0.076, fw));
      m *= step(0.0, dot(N, d));
      color = mix(color, vec3(1.0), m);
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

// 電荷の粒の材質。kind は 'proton'（＋）・'electron'（−）。同じ kind は同じ材質を使い回す（粒ごとに作らない）
const _chargeMats = new Map();
export function chargeMaterial(kind) {
  if (_chargeMats.has(kind)) return _chargeMats.get(kind);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: new THREE.Color(CHARGE_COLORS[kind]) },
      signKind:  { value: kind === 'proton' ? 1 : -1 },
    },
    vertexShader: VERT, fragmentShader: FRAG,
  });
  _chargeMats.set(kind, m);
  return m;
}

// 印の無い粒（中性子）。電荷の粒と同じ塗り方で、色だけ変える。
// 色は画面にそのまま出る値で入れる（new THREE.Color(hex) は明るい色ほど暗く沈んで出るため、灰がくすんだ）。
// 0xc4cad6 では白に近く、はじめの視点で原子核の輪郭がぼやけたので、少し濃くした（2026-09-30）
let _neutralMat = null;
export function neutralMaterial() {
  if (_neutralMat) return _neutralMat;
  _neutralMat = new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: new THREE.Color().setHex(0xaeb6c2, THREE.LinearSRGBColorSpace) },
      signKind:  { value: 0 },
    },
    vertexShader: VERT, fragmentShader: FRAG,
  });
  return _neutralMat;
}

// 光で塗る部品（布・回転台）を明るくする：同じ色で自分でも光らせる（glow は 0〜1。上からの光の陰影は残る）
export function brightLambert(hex, glow, extra) {
  return new THREE.MeshLambertMaterial(Object.assign({ color: hex, emissive: hex, emissiveIntensity: glow }, extra || {}));
}
