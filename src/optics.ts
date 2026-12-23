import * as THREE from 'three'

const screenVertex = /* glsl */ `
varying vec2 uvScreen;
void main(){
  uvScreen=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`
const composite = /* glsl */ `
varying vec2 uvScreen;
uniform sampler2D fjord;
vec3 sceneLight(vec2 uv) {
  return texture2D(fjord,uv).rgb;
}
`
const first = /* glsl */ `
${composite}
uniform vec2 stepUV;
vec3 bright(vec2 p) {
  vec3 c=sceneLight(p);
  float peak=max(c.r,max(c.g,c.b));
  return c*mix(.018,.92,smoothstep(.36,1.38,peak));
}
void main(){
  vec2 d=stepUV*.5;
  gl_FragColor=vec4(.25*(bright(uvScreen+d)+bright(uvScreen-d)+
     bright(uvScreen+vec2(d.x,-d.y))+bright(uvScreen+vec2(-d.x,d.y))),1.);
}`

const down = /* glsl */ `
varying vec2 uvScreen;
uniform vec2 stepUV;
uniform sampler2D prev;
void main(){
  vec2 d=stepUV, uv=uvScreen;
  vec3 sum=texture2D(prev,uv).rgb*4.;
  sum+=texture2D(prev,uv+d).rgb;
  sum+=texture2D(prev,uv-d).rgb;
  sum+=texture2D(prev,uv+vec2(d.x,-d.y)).rgb;
  sum+=texture2D(prev,uv+vec2(-d.x,d.y)).rgb;
  sum+=2.*texture2D(prev,uv+vec2(d.x,0.)).rgb;
  sum+=2.*texture2D(prev,uv-vec2(d.x,0.)).rgb;
  sum+=2.*texture2D(prev,uv+vec2(0.,d.y)).rgb;
  sum+=2.*texture2D(prev,uv-vec2(0.,d.y)).rgb;
  gl_FragColor=vec4(sum/16.,1.);
}`

const develop = /* glsl */ `
${composite}
uniform sampler2D b0,b1,b2,b3,b4;
uniform float noiseGain;
vec3 softClip(vec3 c) {
  vec3 excess=max(vec3(0.),c-.64);
  return min(c,.64)+.36*(1.-exp(-excess/.36));
}
vec3 sensorNoise(vec2 p) {
  vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
  v+=dot(v,v.yxz+33.33);
  return fract((v.xxy+v.yxx)*v.zyx)-.5;
}
void main() {
  vec2 uv=uvScreen;
  vec3 color=sceneLight(uv);
  vec3 spread=.036*texture2D(b0,uv).rgb+.070*texture2D(b1,uv).rgb+
              .098*texture2D(b2,uv).rgb+.091*texture2D(b3,uv).rgb+
              .085*texture2D(b4,uv).rgb;
  vec2 v=uv-.5;
  color=(color+spread)*(1.-.23*dot(v,v));
  gl_FragColor=vec4(softClip(max(color,vec3(0.))),1.);
  #include <colorspace_fragment>
  // A weak fixed sensor grain, never a new sheet of noise on every frame.
  vec3 samples=sensorNoise(gl_FragCoord.xy);
  float grain=samples.r+samples.g+samples.b;
  gl_FragColor.rgb+=noiseGain*(grain+.28*samples);
}`

// Work in linear light until the last pass. A small, independent pyramid
// keeps the lamps' outer haloes wider than the point-spread of the stars.
export function createOptics(base: THREE.WebGLRenderTarget, type: THREE.TextureDataType) {
  const quad = new THREE.BufferGeometry()
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const layer = new THREE.Scene(),
    camera = new THREE.Camera()
  const bloom = Array.from(
    { length: 5 },
    () => new THREE.WebGLRenderTarget(8, 8, { type, depthBuffer: false }),
  )
  if (type === THREE.UnsignedByteType)
    for (const target of bloom) target.texture.colorSpace = THREE.SRGBColorSpace
  const scene = { fjord: { value: base.texture } }
  const pass = (name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      name,
      fragmentShader,
      uniforms,
      vertexShader: screenVertex,
      depthTest: false,
      depthWrite: false,
    })
  const passes = bloom.map((_, i) =>
    pass(i ? 'Scatter' : 'Threshold', i ? down : first, {
      ...(i ? { prev: { value: bloom[i - 1].texture } } : scene),
      stepUV: { value: new THREE.Vector2() },
    }),
  )
  const end = pass('Photographic response', develop, {
    ...scene,
    noiseGain: { value: 0.0116 },
    ...Object.fromEntries(bloom.map((t, i) => ['b' + i, { value: t.texture }])),
  })
  const stage = new THREE.Mesh(quad, end)
  stage.frustumCulled = false
  layer.add(stage)
  function resize(width: number, height: number) {
    for (let i = 0; i < bloom.length; i++) {
      passes[i].uniforms.stepUV.value.set(1 / width, 1 / height)
      width = Math.max(1, Math.ceil(width * 0.5))
      height = Math.max(1, Math.ceil(height * 0.5))
      bloom[i].setSize(width, height)
    }
  }
  function render(renderer: THREE.WebGLRenderer) {
    for (let i = 0; i < bloom.length; i++) {
      renderer.setRenderTarget(bloom[i])
      stage.material = passes[i]
      renderer.render(layer, camera)
    }
    renderer.setRenderTarget(null)
    stage.material = end
    renderer.render(layer, camera)
  }
  return { resize, render }
}
