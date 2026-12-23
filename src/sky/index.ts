import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
  type IUniform,
} from 'three'
import { randomSource, surfaceTexture } from '../field.ts'
import { createCurtains } from './curtains.ts'

// All three passes live at optical infinity. Ignore the camera translation
// and write z=w explicitly, including for the sea's oblique reflection camera.
function createAir(time: IUniform<number>, sidereal: IUniform<Matrix3>) {
  const density = surfaceTexture(256)
  density.name = 'High atmosphere · optical depth'
  const material = new ShaderMaterial({
    name: 'Polar night · airglow',
    uniforms: { density: { value: density }, time, sidereal },
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 bearing;
      void main() {
        bearing = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 bearing;
      uniform sampler2D density;
      uniform float time;
      uniform mat3 sidereal;
      void main() {
        vec3 d = normalize(bearing);
        float altitude = max(0., d.y);
        float air = exp(-5.85 * altitude);
        float rim = exp(-14.0 * altitude);
        float west = smoothstep(.04, .65, -d.x);
        vec3 color = vec3(.0009, .0037, .0115) + vec3(.003, .051, .171) * air;
        color += vec3(.135, .119, -.104) * rim;
        color += vec3(-.0015, .0052, .008) * west;
        // A thin high haze in angular coordinates. Perspective compresses
        // the layers near the horizon. The slow wind is independent of the
        // much faster motion of the ionized gas.
        vec2 p = d.xz / (.26 + altitude) + time * vec2(-.00052, .00024);
        vec2 flow = texture2D(density, p * .036).xy - .5;
        p += flow * .097;
        float wisps = flow.x + .56 * (texture2D(density, p * .087).b - .5)
                     + .29 * (texture2D(density, p * .224).r - .5)
                     + .13 * (texture2D(density, p * .456).g - .5);
        color *= 1. + .28 * wisps;
        float lane = dot(d, sidereal * vec3(.56, .81, .16));
        color += vec3(.0011, .0016, .0038) * exp(-54. * lane * lane) * (.8 + wisps);
        gl_FragColor = vec4(color, 1.);
      }
    `,
  })
  const mesh = new Mesh(new SphereGeometry(1, 32, 18), material)
  mesh.name = 'Atmosphere · polar twilight'
  mesh.frustumCulled = false
  mesh.renderOrder = 900
  material.addEventListener('dispose', () => density.dispose())
  return mesh
}

function createStars(time: IUniform<number>, sidereal: IUniform<Matrix3>, pole: Vector3) {
  const random = randomSource(4118855)
  const starCount = 70500
  const positions = new BufferAttribute(new Float32Array(3 * starCount), 3)
  const light = new BufferAttribute(new Float32Array(3 * starCount), 3)
  // Uniform in solid angle, with a few bright stars and many faint ones.
  // The second cap rotates into view over the course of a sidereal day.
  for (let i = 0; i < starCount; i++) {
    const y = i < 41600 ? 1.18 * random() - 0.18 : 0.82 * random() - 1
    const angle = random() * 2 * Math.PI
    const r = Math.sqrt(1 - y * y)
    const x = r * Math.cos(angle),
      z = r * Math.sin(angle)
    const latitude = 0.56 * x + 0.81 * y + 0.16 * z
    const lightFactor = 0.73 + 0.61 * Math.exp(-48 * latitude * latitude)
    positions.setXYZ(i, x, y, z)
    light.setXYZ(i, (lightFactor * 0.015) / (random() + 0.022) ** 1.39, random(), random() * 10)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('luminosity', light)
  const pixelScale = { value: 1 }
  const material = new ShaderMaterial({
    name: 'Sidereal sky',
    uniforms: { time, pixelScale, sidereal, pole: { value: pole } },
    depthWrite: false,
    blending: AdditiveBlending,
    transparent: true,
    toneMapped: false,
    vertexShader: /* glsl */ `
      uniform float time;
      uniform float pixelScale;
      uniform mat3 sidereal;
      uniform vec3 pole;
      attribute vec3 luminosity;
      varying vec3 energy;
      varying vec2 psf;
      varying vec2 axis;
      void main() {
        vec3 p = sidereal * position;
        vec3 view = mat3(viewMatrix) * p;
        if (p.y <= .108 || view.z >= 0.) {
          gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = 1.;
          return;
        }
        vec4 clip = projectionMatrix * vec4(view, 1.);
        gl_Position = clip.xyww;
        float flux = luminosity.x * inversesqrt(1. + .73 * luminosity.x * luminosity.x);
        vec3 cool = vec3(.65, .77, 1.25);
        vec3 warm = vec3(1.13, .91, .71);
        vec3 spectrum = mix(cool, warm, pow(luminosity.y, 3.7));
        float transmission = smoothstep(.108, .342, p.y);
        float shimmer = .04 + .10 * (1. - transmission);
        float flutter = 1. + shimmer * (sin(time * 1.52 + luminosity.z)
                                       + .5 * sin(time * 4.1 + luminosity.z * 31.));
        // A short exposure leaves each point slightly elongated along its
        // own sidereal path. Convolve it with the subpixel optical core.
        float scale = pixelScale * projectionMatrix[1][1];
        float sigma = (.253 + .061 * sqrt(flux)) * scale;
        float area = sigma * sigma + .049;
        float trail = .61 * scale * length(cross(pole, p));
        float major = area + trail * trail;
        gl_PointSize = clamp(6.8 * sqrt(major), 2.0, 24.);
        psf = .5 * gl_PointSize * gl_PointSize / vec2(major, area);
        vec3 motion = mat3(viewMatrix) * cross(pole, p);
        axis = normalize((motion.xy * view.z - motion.z * view.xy) * vec2(1., -1.) + .00001);
        energy = spectrum * flux * transmission * flutter * (1.225 + .315*flux) * min(1.0, 1.5 * sigma * sigma / area);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 energy;
      varying vec2 psf;
      varying vec2 axis;
      void main() {
        vec2 p = gl_PointCoord - .5;
        vec2 q = vec2(dot(p, axis), dot(p, vec2(-axis.y, axis.x)));
        float radius = dot(q * q, psf);
        gl_FragColor = vec4(energy * (exp(-radius) + .009 * exp(-.35 * radius)), 1.);
      }
    `,
  })
  const stars = new Points(geometry, material)
  stars.name = 'Stars · celestial sphere'
  stars.frustumCulled = false
  stars.renderOrder = -1000
  const viewport = new Vector4()
  stars.onBeforeRender = (renderer) => {
    // Together with the projection's vertical scale, the ratio of the
    // current focal length in pixels to that of the reference framing.
    pixelScale.value = renderer.getCurrentViewport(viewport).w / (2 * 835)
  }
  return stars
}

export function createSky() {
  const group = new Group()
  group.name = 'Sky'
  const time = { value: 0 }
  const glow = { value: 0.65 }
  // Viewed from 68°N. Only the star catalogue and faint galactic band
  // rotate with the celestial sphere. Auroral coordinates stay terrestrial.
  const latitude = (68 * Math.PI) / 180
  const pole = new Vector3(0, Math.sin(latitude), -Math.cos(latitude))
  const rotation = new Matrix4()
  const sidereal = { value: new Matrix3() }
  const curtains = createCurtains({ time, glow })
  const layers = {
    atmosphere: createAir(time, sidereal),
    stars: createStars(time, sidereal, pole),
    aurora: curtains.mesh,
  }
  group.add(layers.atmosphere, layers.stars, layers.aurora)
  return {
    group,
    layers,
    setQuality: curtains.setQuality,
    update(seconds: number) {
      time.value = seconds
      sidereal.value.setFromMatrix4(rotation.makeRotationAxis(pole, (-2 * Math.PI * seconds) / 86164.09))
      glow.value =
        0.65 +
        0.117 * Math.sin(0.151 * seconds) +
        0.064 * Math.sin(0.27 * seconds) +
        0.039 * Math.sin(0.55 * seconds)
    },
    getGlow: () => glow.value,
  }
}
