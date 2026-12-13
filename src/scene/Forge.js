import { glazeBottle } from './RingReflections.js';
import { Quench } from './Quench.js';
import { Ripples } from './Ripples.js';
import * as T from 'three';
import { agedPaper, wetBarrel, createPool, wetStone, wallMirrors } from './Damp.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const bath = 1.42;
// Layer zero is the interior. Each wall and its fixtures share a layer.
const wallLayers = { LeftWall: 1, RearWall: 2, RightWall: 3 };

function workshop(root) {
  const moon = new T.PointLight(0x91c7ff,3.1,6);
  moon.position.set(1.18,2.52,-1.65);
  const rim = new T.DirectionalLight(0xb2cdff,0.59);
  rim.position.set(-3,4,2);
  const bounce = new T.PointLight(0xffb671, 2, 4);
  bounce.position.set(-1,1.37,1.82);
  root.add(moon,rim,bounce);
  return { moon,rim,bounce };
}

function steamCloud(root) {
  // Advect two scales of noise through each puff. A shared texture keeps
  // this inexpensive while individual offsets break up repeating patterns.
  const pixels=new Uint8Array(128*128);
  for(let i=0;i<pixels.length;i++) pixels[i]=Math.random()*256;
  const map=new T.DataTexture(pixels,128,128,T.RedFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.needsUpdate=true;
  const clock={value:0};
  const puffs = Array.from({length:128},()=>{
    const material=new T.SpriteMaterial({depthWrite:false,transparent:true});
    const seed={value:Math.random()};
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{vaporMap:{value:map},vaporTime:clock,seed});
      shader.vertexShader='varying vec2 vaporUv;\n'+shader.vertexShader.replace('void main() {','void main() { vaporUv=uv;');
      shader.fragmentShader=`
        varying vec2 vaporUv;
        uniform sampler2D vaporMap;
        uniform float vaporTime,seed;
        float cloud(vec2 p){
          vec2 i=floor(p),f=fract(p);
          return texture2D(vaporMap,(i+f*f*(3.-2.*f)+.5)/128.).r;
        }
      `+shader.fragmentShader.replace('#include <map_fragment>',`
        vec2 q=vaporUv-.5;
        vec2 p=q*4.+vec2(seed*79.,-vaporTime*2.1);
        vec2 drift=vec2(cloud(p),cloud(p+7.))-.5;
        float density=cloud(p+drift)+.48*cloud(2.8*p+drift*2.+vaporTime*.48);
        float edge=1.-smoothstep(.08,.49,length(q+.12*drift));
        diffuseColor.a*=edge*smoothstep(.18,1.16,density)*(1.-smoothstep(.4,.5,length(q)));
      `);
    };
    const puff = new T.Sprite(material);
    root.add(puff);
    puff.visible=false;
    return puff;
  });
  let cursor=0, debt=0, residual=0;
  const warmth=new Float32Array(32);
  const film=new Float32Array(32);
  const weights=new Float32Array(32);
  function spawn(x,y,z,attached){
    const p=puffs[cursor++%puffs.length];
    p.visible=true;
    p.position.set(x,y,z);
    p.userData={
      age:0, dx:Math.random()-.5, attached,
      speed:attached ? .21+Math.random()*.39 : .68+Math.random()*.96,
      life:attached ? .69+Math.random()*.39 : 1.25
    };
  }
  function update(dt,blade,energy,depth,heat,dx,dy){
    clock.value+=dt;
    const {x,y}=blade.position;
    debt+=energy*64;
    while(debt>=1) {
      debt--;
      spawn(x+(Math.random()<.5?-1:1)*(.027+Math.random()*.062),.012,Math.random()*.116-.058,false);
    }
    // Surface incandescence vanishes before the steel stops evaporating water.
    // Retain a slower thermal response for each wetted segment.
    // Residual heat outlasts the visible glow. The hearth dries the film
    // rapidly only once the blade is actually above the coals again.
    const atFire=(1-T.MathUtils.smoothstep(Math.abs(x),.16,.4))*heat[0];
    let sum=0;
    for(let i=0;i<heat.length;i++){
      const h=i*1.31/(heat.length-1);
      const under=h<depth;
      warmth[i]=Math.max(heat[i],warmth[i]*Math.exp(-dt*(under ? .43 : .16)));
      film[i]=under ? 1 : film[i]*Math.exp(-dt*(.21+warmth[i]*.27+atFire*13));
      weights[i]=under ? 0 : Math.max(0,warmth[i]-.085)*film[i];
      sum+=weights[i];
    }
    // A moving blade sweeps out a longer trail between successive puffs.
    const travel=Math.min(Math.abs(dx),2*dt);
    residual+=sum*(12*dt+18*travel);
    while(residual>=1 && sum>0){
      residual--;
      let sample=Math.random()*sum, i=0;
      while(i<weights.length-1 && sample>weights[i]) sample-=weights[i++];
      const h=i*1.31/(heat.length-1);
      const width=Math.min(.077,h*.31);
      const side=(Math.random()<.5?-1:1)*width*(.5+Math.random()*.6);
      spawn(x+side*Math.cos(blade.rotation.y),y+h,.006+.26*width-side*Math.sin(blade.rotation.y),true);
    }
    for(const p of puffs) if(p.visible) {
      const s=p.userData;
      s.age+=dt;
      const cling=s.attached ? Math.exp(-s.age*3.2) : 0;
      p.position.x+=cling*dx+dt*(s.dx*.68+.21*Math.sin(s.age*7+s.dx*4))*(s.attached ? .53 : 1);
      p.position.y+=cling*dy;
      p.position.y+=dt*s.speed;
      const size=s.attached ? .083+s.age*.34 : .115+s.age*.61;
      p.scale.set(size,size*1.32,1);
      const warm=(s.attached ? .19 : 1)*Math.exp(-s.age*9);
      p.material.color.setRGB(.51+warm*.86,.68+warm*.05,.81-warm*.51);
      p.material.rotation+=dt*s.dx;
      p.material.opacity=(s.attached ? .165 : .118)*Math.max(0,1-s.age/s.life)**1.85;
      p.visible=s.age<s.life && p.position.y>-.033;
    }
  }
  update.reset=()=>{
    warmth.fill(0);
    film.fill(0);
    debt=residual=0;
    for(const p of puffs) p.visible=false;
  };
  return update;
}

export class Forge {
  constructor(flame) {
    this.flame=flame;
    this.group = new T.Group();
    this.lights=workshop(this.group);
    this.room={value:.32};
    this.fireBounce=new T.PointLight(0xff853b,9,6,1.6);
    this.fireBounce.position.set(0,.74,-.56);
    this.group.add(this.fireBounce);
    this.quench=new Quench(this.group,bath);
    this.mesh = new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial({
      color:0xd2e5fe, metalness:0.93, roughness:0.19
    }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.steam = steamCloud(this.group);
    this.settings = { x:0, tip:0.18, fireReflection:1.2, roomLight:.32, cycle:true, collision:true };
    this.grid = new T.Matrix4();
    this.prev = new T.Vector3();
    this.heat = new Float32Array(32);
    this.clock=0;
    this.waves=new Ripples();
    this.ripple={value:this.waves.surface};
    this.time={value:0};
    this.water = createPool(this.group,this.time,this.ripple);
    this.mirrors=wallMirrors(this.group);
    this.wallFrame=0;
    this.masonry=[];
    this.puddles = createPool(this.group,this.time,this.ripple,true);
    // Reflections see the complete workshop even from outside the room.
    for (const mirror of [...this.mirrors, this.water, this.puddles]) {
      mirror.camera.layers.enableAll();
    }
  }

  updateCutaway(camera) {
    // Switch just before the near plane reaches the innermost fixtures.
    // Adjacent walls can both obstruct the view at a corner.
    const {x,z} = camera.position;
    const layers = camera.layers;
    for (const [section, distance] of [
      ['LeftWall', 5.08+x], ['RearWall', 2.82+z], ['RightWall', 5.08-x],
    ]) {
      const layer = wallLayers[section];
      if (distance <= camera.near) layers.disable(layer);
      else if (distance > camera.near + .06) layers.enable(layer);
    }
  }

  reflect(renderer,scene,camera) {
    this.puddles.visible = false;
    this.ceiling.visible=true;
    this.water.visible=false;
    for (const wall of this.masonry) wall.visible=false;
    // Stagger the three views to limit the number of scene passes per frame.
    const mirror=this.mirrors[this.wallFrame++%3];
    mirror.onBeforeRender(renderer,scene,camera);
    mirror.visible=false;
    mirror.project.copy(mirror.matrixWorld).invert().premultiply(mirror.material.uniforms.textureMatrix.value);
    for (const wall of this.masonry) wall.visible=true;
    this.water.visible=true;
    this.water.capture(renderer,scene,camera);
    this.puddles.visible = true;
    this.puddles.capture(renderer,scene,camera);
    this.ceiling.visible=false;
  }

  async load(onProgress) {
    const {scene} = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL+'forge.glb?v=3', onProgress);
    const blade = scene.getObjectByName('Blade_Damascene');
    this.mesh.geometry.dispose();
    this.mesh.geometry = blade.geometry;
    blade.removeFromParent();
    const materials = new Set();
    for (const mesh of [...scene.children]) {
      const mat = mesh.material;
      const wallLayer = wallLayers[mesh.name.split('_')[0]];
      if (wallLayer) mesh.layers.set(wallLayer);
      mesh.castShadow = !wallLayer && !['Workshop','Hearth_Heart'].some(prefix => mesh.name.startsWith(prefix));
      mesh.receiveShadow = mat.name !== 'Flagstone';
      if (mat.name==='Castle'){
        this.masonry.push(mesh);
        if (!materials.has(mat)) wetStone(mat,this.mirrors);
      }
      if(mat.name==='Flagstone') wetStone(mat,[]);
      if(['Flax','Water stained'].includes(mat.name)) agedPaper(mat);
      if(mesh.name.startsWith('Ceiling_')){
        this.ceiling=mesh;
        mesh.visible=false;
      }
      if (!materials.has(mat)) {
        materials.add(mat);
        if (mat.name === 'Bronze' || mat.name === 'Gilt') mat.metalness *= 0.62;
        if (mat.name === 'Sapphire') {
          mat.emissiveIntensity = 0;
          mat.roughness = 0.28;
          mat.envMap = this.mesh.material.envMap;
        }
        if (mat.name === 'Wrought') mat.metalness = 0.56;
        if (mat.name === 'Glass') {
          mat.onBeforeCompile = shader => {
            shader.uniforms.room=this.room;
            shader.vertexShader='varying float elevation;\n'+shader.vertexShader.replace('#include <begin_vertex>','elevation=position.y;\n#include <begin_vertex>');
            shader.fragmentShader='uniform float room; varying float elevation;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
              outgoingLight=room*vec3(.16,.33,.57)*(.085+1.55*smoothstep(0.2,2.4,elevation));
              #include <opaque_fragment>
            `);
          };
        }
      }
      if (mesh.name.startsWith('Bottles_') && !['Scale','Patina'].includes(mat.name)) {
        mesh.material=glazeBottle(mat,this.flame,this.mesh.material.envMap);
      }
      if (mesh.name==='Quench_Oak' || mesh.name==='Quench_Wrought') {
        // The benches and rafters share the dry oak material in the GLB.
        mesh.material=mat.clone();
        wetBarrel(mesh.material,this.quench.trails,this.fireBounce,this.room,bath,this.flame);
      }
      if (mesh.name.startsWith('Hilt_')) {
        mesh.position.set(0,0,0);
        this.mesh.add(mesh);
      } else this.group.add(mesh);
    }
  }

  attachHeat() {
    const mat=this.mesh.material;
    const reflect=mat.onBeforeCompile;
    mat.onBeforeCompile=shader=>{
      reflect(shader);
      shader.uniforms.uBladeHeat={value:this.heat};
      shader.vertexShader='varying float bladeY;\n'+shader.vertexShader.replace('#include <begin_vertex>','bladeY=position.y;\n#include <begin_vertex>');
      shader.fragmentShader='varying float bladeY; uniform float uBladeHeat[32];\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        float h=clamp(bladeY*31./1.31,0.,30.999);
        int k=int(h);
        float temp=mix(uBladeHeat[k],uBladeHeat[k+1],fract(h));
        outgoingLight=mix(outgoingLight,vec3(3.6,0.58*temp*temp,0.026)*temp, temp*temp);
        #include <opaque_fragment>
      `);
    };
  }

  update(dt,plane,size,fluid,state) {
    const s=this.settings;
    this.room.value=s.roomLight;
    this.lights.moon.intensity=3.1*s.roomLight;
    this.lights.rim.intensity=.59*s.roomLight;
    this.lights.bounce.intensity=2*s.roomLight;
    this.time.value+=dt;
    if(s.cycle) {
      this.clock=(this.clock+dt)%11.25;
      const ease=(a,b)=>T.MathUtils.smoothstep(this.clock,a,b);
      s.x=bath*(ease(4,5.3)-ease(9.95,11.19));
      s.tip=0.17+0.19*(ease(3.4,4.2)-ease(10.25,11.25))-1.10*(ease(5.3,6.45)-ease(7.1,8));
    }
    const overWater=Math.abs(s.x-bath)<0.315;
    if(!overWater) s.tip=Math.max(s.tip,0.13);
    const blade=this.mesh;
    const dx=s.x-blade.position.x, dy=s.tip-blade.position.y;
    blade.position.set(s.x,s.tip,0);
    blade.rotation.y=-0.22+0.18*Math.sin(this.time.value*1.65);
    blade.updateMatrixWorld();
    let cooling=0;
    for(let i=0;i<this.heat.length;i++) {
      const y=s.tip+i*1.31/31;
      const immersed=overWater && y<-0.033;
      const power=Math.exp(-16*s.x*s.x-3.7*(y-0.31)**2)*state.brightness*state.light;
      const old=this.heat[i];
      this.heat[i]=T.MathUtils.damp(old,Math.min(1,power*1.65),immersed?12:power*1.65>old?1:0.12,dt);
      if(immersed) cooling+=(old-this.heat[i])/16;
    }
    const depth=overWater ? Math.max(0,-.033-s.tip) : 0;
    this.steam(dt,blade,Math.max(0,cooling),depth,this.heat,dx,dy);
    this.quench.update(dt,blade,this.waves,depth,cooling);
    this.waves.update(dt,s.x-bath,depth,cooling,blade.rotation.y);
    const {uGridToObject,uRing,uWallVelocity}=fluid.obstacle;
    // Negative radius selects the tapered blade in the shared distance field.
    uRing.value.set(-1,s.collision?0.095:0);
    const source=fluid.params.emitterPos;
    this.grid.makeScale(size,size,1).setPosition(-source.x*size,-source.y*size,0);
    uGridToObject.value.copy(blade.matrixWorld).invert().multiply(plane.matrixWorld).multiply(this.grid);
    const p=plane.worldToLocal(blade.position.clone());
    uWallVelocity.value.set(p.x-this.prev.x,p.y-this.prev.y).multiplyScalar(fluid.resolution/(size*Math.max(dt,0.001))).clampLength(0,200);
    this.prev.copy(p);
    return Math.abs(dx)/Math.max(dt,0.001)*Math.exp(-9*s.x*s.x);
  }
}
