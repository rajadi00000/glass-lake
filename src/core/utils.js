// smoothstep with the edges first, matching GLSL; also works with a > b for a falling edge
export const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// changing a define recompiles the shader, so only do it when the value really changes
export function setDefine(material, key, value) {
  if (material.defines[key] === value) return;
  material.defines[key] = value;
  material.needsUpdate = true;
}
