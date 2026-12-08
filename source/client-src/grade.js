// Final colour-grade pass (High quality only): gentle contrast, saturation,
// warm highlights / cool shadows and a soft vignette for an anime-film look.
export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.32 }, uSat: { value: 1.12 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uVig; uniform float uSat; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat);
      c = mix(c, c * vec3(0.93, 0.96, 1.08), smoothstep(0.45, 0.0, l) * 0.6);
      c = mix(c, c * vec3(1.06, 1.0, 0.92), smoothstep(0.55, 1.0, l) * 0.5);
      c = (c - 0.5) * 1.06 + 0.5;
      vec2 d = vUv - 0.5; d.x *= 0.8;
      c *= 1.0 - uVig * smoothstep(0.25, 0.75, length(d));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};
