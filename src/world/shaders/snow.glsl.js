export const snowVertex = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uCam;
uniform float uBox;
uniform float uSize;
uniform float uScale;
uniform float uWind;
varying float vFade;
void main() {
  vec3 p = position;
  p.y -= uTime * (0.9 + aSeed * 0.9);
  p.x += sin(uTime * 0.6 + aSeed * 20.0) * 0.7 + uTime * uWind;
  p.z += cos(uTime * 0.45 + aSeed * 13.0) * 0.6;
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aSeed * 0.8) * uScale / max(-mv.z, 0.1);
  vFade = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(p - uCam));
}
`;

export const snowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAmount;
varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d) * vFade * uAmount;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;
