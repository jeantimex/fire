import * as T from 'three';

// Each fan follows the initial trajectory of its jet. The thin membrane
// between the leading drops drains and tears before those drops land.
export class Splash {
  constructor(root, bath, level) {
    this.bath = bath;
    this.level = level;
    const geo = new T.PlaneGeometry(1, 1, 22, 8);
    const mat = new T.ShaderMaterial({
      side: T.DoubleSide, transparent: true, depthWrite: false,
      uniforms: {
        flight: { value: new T.Vector4() },
        basin: { value: bath }
      },
      vertexShader: `
        uniform vec4 flight;
        varying vec3 world;
        varying vec2 sheet;
        varying float thin;
        void main() {
          float age = flight.x, speed = flight.y, lift = flight.z;
          float u = uv.x * 2. - 1.;
          float phase = flight.w + u * 8.;
          float lobes = .72 + .17*cos(phase) + .11*sin(2.67*phase);
          float taper = (1. - u*u) * lobes;
          float t = age * (.31 + .69*uv.y);
          float reach = speed*t*(.56 + .32*taper);
          float rise = max(0., lift*t - 4.905*t*t);
          float height = rise * uv.y * taper - .008*(1.-uv.y);
          float width = .026 + .29*reach;
          vec3 p = vec3(reach - u*u*width*.38, height, u*width);
          world = (modelMatrix*vec4(p,1.)).xyz;
          sheet = vec2(u,uv.y);
          thin = smoothstep(.024,.135,age) + .26*(1.-taper);
          gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
        }`,
      fragmentShader: `
        varying vec3 world;
        varying vec2 sheet;
        varying float thin;
        uniform float basin;
        void main(){
          vec3 n = normalize(cross(dFdx(world),dFdy(world)));
          vec3 eye = normalize(cameraPosition-world);
          vec3 ray = reflect(-eye,n);
          float edge = pow(1.-clamp(abs(dot(eye,n)),0.,1.),3.);
          float rim = smoothstep(.89,1.,sheet.y);
          float glow = pow(max(0.,dot(ray,normalize(vec3(-1.,.36,.17)))),8.);
          vec3 col = mix(vec3(.015,.028,.041),vec3(.37,.55,.79),smoothstep(.12,.96,ray.y));
          col += glow*vec3(1.8,.61,.09) + rim*vec3(.14,.21,.28);
          float fade = 1.-smoothstep(.38,1.,thin);
          fade *= 1.-smoothstep(.39,.44,length(world.xz-vec2(basin,0.)));
          gl_FragColor = vec4(col,fade*(.29+.4*edge+.29*rim));
        }`
    });
    this.fans = Array.from({length:12}, () => {
      const fan = new T.Mesh(geo,mat.clone());
      fan.frustumCulled = false;
      fan.renderOrder = 3;
      root.add(fan);
      return fan;
    });
    mat.dispose();
    this.reset();
  }

  reset() {
    this.cursor = 0;
    for (const m of this.fans) m.visible = false;
  }

  launch(x,z,angle,speed,lift) {
    const m = this.fans[this.cursor++ % this.fans.length];
    m.position.set(x,this.level,z);
    m.rotation.y = -angle;
    m.material.uniforms.flight.value.set(0,speed,lift,angle*13.);
    m.visible = true;
  }

  update(dt) {
    for (const m of this.fans) if (m.visible) {
      const flight = m.material.uniforms.flight.value;
      flight.x += dt;
      m.visible = flight.x < .135;
    }
  }
}
