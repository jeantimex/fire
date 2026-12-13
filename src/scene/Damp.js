import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

const noise = `
  float hash2(vec2 p){
    vec3 p3 = fract(vec3(p.xyx)*.1031);
    p3 += dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float mist(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash2(i),hash2(i+vec2(1.,0.)),f.x),
               mix(hash2(i+vec2(0.,1.)),hash2(i+1.),f.x),f.y);
  }
  float damp(vec2 p) {
    return mist(p)*.55+mist(p*2.3)*.26+mist(p*5.2)*.13+mist(p*13.2)*.06;
  }
`;

export function createPool(root, clock, ripple, floor=false) {
  const mesh = new Reflector(floor ? new T.PlaneGeometry(11,9) : new T.PlaneGeometry(.892,.892,95,95), {
    textureWidth:floor?768:512, textureHeight:floor?512:384, multisample:0, clipBias:0.001
  });
  mesh.position.set(floor?0:1.42,floor?-.851:-.033,0);
  mesh.rotation.x=-Math.PI/2;
  root.add(mesh);
  // Reflections are scheduled explicitly to avoid recursive renders.
  mesh.capture=mesh.onBeforeRender.bind(mesh);
  mesh.onBeforeRender=()=>{};
  const mat=mesh.material;
  mat.transparent=floor;
  mat.depthWrite=!floor;
  Object.assign(mat.uniforms,{uRipple:ripple,uClock:clock, under:{value:null}});
  mat.vertexShader='varying vec2 pool;\n'+mat.vertexShader.replace('vUv =','pool=position.xy; vUv =');
  if(!floor){
    mat.vertexShader='uniform sampler2D uRipple;\n'+mat.vertexShader.replace(
      'gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );',
      'vec3 p=position; p.z=(texture2D(uRipple,pool/.896+.5).b-128./255.)*.058; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);'
    );
  }
  mat.fragmentShader=`
    varying vec2 pool;
    varying vec4 vUv;
    uniform sampler2D tDiffuse;
    uniform sampler2D uRipple, under;
    uniform float uClock;
    ${noise}
    void main() {
      vec2 uv=vUv.xy/vUv.w;
      ${floor?`
        float r=length(pool);
        float basin=distance(pool,vec2(1.42,0.));
        float wet=damp(pool*2.6)+.17*exp(-basin*1.16)-.32*exp(-r*r);
        float film=smoothstep(.34,.64,wet)*smoothstep(.56,1.25,r);
        if(film<.01)discard;
        vec2 grain=vec2(mist(pool*56.),mist(pool*63.+7.))-.5;
        uv+=grain*mix(.048,.008,film);
        vec3 image=texture2D(tDiffuse,uv).rgb;
        vec3 color=min(vec3(1.8),image)*vec3(.42,.47,.54);
        gl_FragColor=vec4(color,film*.72);
      `:`
        float r=length(pool);
        if(r>.446)discard;
        vec2 st=pool/.896+.5;
        vec3 slopes=texture2D(uRipple,st).rgb-vec3(128./255.);
        vec2 bend=slopes.xy*1.48 + .016*(vec2(mist(pool*11.+uClock*.24),mist(pool*7.-uClock*.32))-.5);
        bend-=pool*.12*smoothstep(.427,.445,r);
        vec3 eye=normalize(cameraPosition-vec3(1.42+pool.x,-.033,-pool.y));
        vec3 normal=normalize(vec3(bend.x,1.,-bend.y));
        float facing=clamp(dot(normal,eye),0.,1.);
        float fresnel=.035+.965*pow(1.-facing,5.);
        vec2 offset=(mat3(viewMatrix)*vec3(bend.x,0.,-bend.y)).xy;
        offset.y+=dot(eye.xz,vec2(bend.x,-bend.y))*.67;
        vec3 reflected=texture2D(tDiffuse,uv+.22*offset).rgb;
        vec2 screen=gl_FragCoord.xy/vec2(textureSize(under,0));
        vec3 submerged=texture2D(under,screen-.13*offset+vec2(0.,-.028)*(1.-facing)).rgb;
        float caustic=mist(pool*14.+.45*uClock+slopes.xy)+.42*mist(pool*27.-.67*uClock);
        vec3 deep=vec3(.003,.012,.017)+submerged*vec3(.16,.39,.45)*(.76+.37*caustic);
        deep+=vec3(.011,.023,.029)*smoothstep(.85,1.2,caustic)*facing;
        vec3 water=mix(deep,reflected,.12+.88*fresnel);
        vec3 lightDir=normalize(vec3(-.7,.58,-.34));
        float glint=pow(max(0.,dot(reflect(-eye,normal),lightDir)),135.);
        water+=vec3(1.4,.65,.21)*glint;
        // Broad window and furnace highlights break into facets on moving waves.
        vec3 ray=reflect(-eye,normal);
        float sky=smoothstep(.52,.94,ray.y)*(1.-.92*facing);
        float streak=pow(max(0.,dot(ray,normalize(vec3(-.75,.46,-.32)))),18.);
        float crest=smoothstep(.012,.26,length(bend));
        water+=vec3(.14,.24,.35)*sky*(.21+crest);
        water+=vec3(.84,.27,.046)*streak*(.095+crest);
        water+=vec3(.05,.09,.14)*crest;
        water*=1.-.57*smoothstep(.415,.446,r);
        gl_FragColor=vec4(water,1.);
      `}
    }`;
  return mesh;
}

// Mottling and tide marks on the absorbent paper scraps.
export function agedPaper(mat) {
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 scrap;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', 'scrap=position;\n#include <begin_vertex>');
    shader.fragmentShader='varying vec3 scrap;\n'+noise+shader.fragmentShader.replace(
      '#include <map_fragment>', `
        #include <map_fragment>
        float blot=damp(scrap.xz*13.)+.075*mist(scrap.xz*153.);
        float wet=smoothstep(.51,.56,blot);
        float edge=1.-smoothstep(.0,.027,abs(blot-.535));
        diffuseColor.rgb*=vec3(.84,.77,.68)*(.8+.38*mist(scrap.xz*93.))*(1.-.48*wet-.23*edge);
      `);
  };
}

// Capture wall reflections in wall coordinates, excluding the wall itself.
export function wallMirrors(root){
  return [[0,-3.5,0],[-5.08,0,Math.PI/2],[5.08,0,-Math.PI/2]].map(([x,z,angle])=>{
    const m=new Reflector(new T.PlaneGeometry(11,5),{
      textureWidth:384,textureHeight:256,multisample:0
    });
    m.position.set(x,1.65,z);
    m.rotation.y=angle;
    m.visible=false;
    root.add(m);
    m.project=new T.Matrix4();
    return m;
  });
}

export function wetStone(mat, mirrors) {
  mat.onBeforeCompile = shader => {
    if(mirrors.length) {
      shader.uniforms.wallMatrices={value:mirrors.map(m=>m.project)};
    shader.uniforms.wallImages={value:mirrors.map(m=>m.getRenderTarget().texture)};
    }
    shader.vertexShader='varying vec3 stone;\n'+shader.vertexShader.replace('#include <begin_vertex>','stone=position;\n#include <begin_vertex>');
    shader.fragmentShader='uniform mat4 wallMatrices[3]; uniform sampler2D wallImages[3]; varying vec3 stone;\n'+noise+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 st=stone.xz+stone.y*vec2(.025,.26);
      float stain=damp(st*vec2(5.,2.))+.38*exp(-max(0.,stone.y+.86)*1.4);
      vec2 masonry=vec2(abs(stone.x)>5.?stone.z:stone.x,stone.y);
      float trails=damp(masonry*vec2(11.,.75));
      float wetness=smoothstep(.44,.76,stain*.75+trails*.44);
      if(stone.y<-.85)wetness=max(.52,wetness);
      diffuseColor.rgb*=mix(1.,.39,wetness);
      roughnessFactor=mix(roughnessFactor,.31,wetness);
    `).replace('#include <opaque_fragment>',`
      float occlusion=mix(.035,1.,smoothstep(.53,1.26,length(stone.xz)));
      occlusion*=mix(.04,1.,smoothstep(.43,.85,length(stone.xz-vec2(1.42,0.))));
      occlusion*=mix(.08,1.,smoothstep(.26,.65,length(stone.xz-vec2(-1.43,-.56))));
      outgoingLight*=occlusion;
      ${mirrors.length?`if(stone.y>-.855 && (stone.z<-3.49 || abs(stone.x)>5.07)){
        int side=abs(stone.x)>5.07?(stone.x<0.?1:2):0;
        vec4 projected=wallMatrices[side]*vec4(stone,1.);
        vec2 coord=projected.xy/projected.w;
        vec2 scatter=vec2(mist(masonry*27.),mist(masonry*35.))-.5;
        coord+=scatter*.055+(trails-.5)*.028;
        vec3 reflected=side==0?texture2D(wallImages[0],coord).rgb:
          side==1?texture2D(wallImages[1],coord).rgb:texture2D(wallImages[2],coord).rgb;
        outgoingLight+=min(reflected,vec3(2.))*wetness*wetness*.083;
      }`:''}
      #include <opaque_fragment>
    `);
  };
}

// Keep the porous wood visible underneath a smoother film of water.
export function wetBarrel(mat, trails, fire, room, bath, flame) {
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      plume:flame.uFluidTex, sourceUV:flame.uEmitterPos, flameColor:flame.uTint,
      emission:flame.uBrightness, runoff:{value:trails}, bathX:{value:bath}, roomLight:room,
      hearth:{get value(){return fire.intensity;}}
    });
    shader.vertexShader='varying vec3 barrelPos;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','barrelPos=position;\n#include <begin_vertex>');
    shader.fragmentShader=noise+`
      varying vec3 barrelPos;
      uniform sampler2D plume;
      uniform vec2 sourceUV;
      uniform vec3 flameColor;
      uniform float bathX,hearth,roomLight,emission;
      uniform vec4 runoff[${trails.length}];
    `+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 radial=barrelPos.xz-vec2(bathX,0.);
      float radius=length(radial);
      vec2 dir=radial/max(radius,.0001);
      float down=.012-barrelPos.y;
      float arc=atan(dir.y,dir.x)*.487;
      float outside=smoothstep(.445,.48,radius);
      float warp=.013*(mist(vec2(arc*16.,down*11.))-.5)+.003*(mist(vec2(arc*30.,down*42.))-.5);
      vec2 wood=vec2(arc+warp,down);
      float grain=damp(wood*vec2(61.,3.5));
      float broad=damp(wood*vec2(12.,2.4));
      float rimFilm=1.-smoothstep(.022,.061+.16*broad,down);
      float stain=smoothstep(.28,.58,.48*grain+.52*broad-.068*down);
      float seam=abs(fract(arc*26./(6.283185*.487)+.5)-.5);
      stain=max(stain,.92*smoothstep(.31,.495,seam));
      float wet=max(rimFilm,stain);
      wet=max(wet,.71*smoothstep(.78,.86,down));
      float stream=0.;
      float flowSlope=0.;
      float bead=0.;
      float tilt=0.;
      for(int j=0;j<${trails.length};j++){
        vec4 hit=runoff[j];
        if(hit.w<=0. || dot(dir,hit.xy)<.984)continue;
        float angle=atan(hit.y,hit.x);
        float meander=.012*sin(down*23.+angle*7.)+.004*sin(down*67.+angle*18.);
        float offset=.487*(dir.x*hit.y-dir.y*hit.x+meander)+warp*.17;
        float size=.002+.007*hit.w*(.78+.42*grain);
        float head=hit.z;
        float tail=smoothstep(.0,.53,hit.w)*outside;
        float trail=(1.-smoothstep(.28,1.65,abs(offset)/size))*tail;
        trail*=1.-smoothstep(head,head+.008,down);
        if(trail>stream){
          flowSlope=clamp(offset/size,-1.,1.)*trail;
          stream=trail;
        }
        float tip=1.-smoothstep(.48,1.25,length(vec2(offset,(head-down)*.6))/size);
        if(tip*tail>bead){
          bead=tip*tail;
          tilt=offset/size;
        }
      }
      // Small drops pin below the hoops and gather on the end grain.
      float band=min(abs(down-.141),min(abs(down-.518),abs(down-.813)));
      vec2 cell=vec2(arc,down)*vec2(51.,37.);
      vec2 id=floor(cell);
      vec2 local=fract(cell)-.5;
      vec2 center=vec2(hash2(id+4.),hash2(id-3.))*.45-.225;
      float chance=.097+.23*rimFilm+.28*(1.-smoothstep(.0,.041,band))+.13*stain;
      float size=.061+.203*hash2(id+11.);
      vec2 q=(local-center)/size;
      float d=length(q);
      float coverage=clamp(fwidth(d)*.5,.12,.7);
      float beads=outside*step(hash2(id),chance)*(1.-smoothstep(.78-coverage,1.+coverage,d));
      wet=max(max(beads,wet),stream);
      float film=mix(wet*wet,.52,stream);
      diffuseColor.rgb*=mix(1.,.32,wet)*(1.-.14*stream);
      float lip=1.-smoothstep(.015,.058,down);
      roughnessFactor=mix(roughnessFactor,.185+.32*lip,wet);
    `).replace('#include <opaque_fragment>',`
      vec3 n=inverseTransformDirection(normal,viewMatrix);
      vec3 baseN=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      // The thin upward faces of the hoops otherwise reflect a solid sky strip.
      float ledge=smoothstep(.26,.94,abs(baseN.y));
      float hoopTop=ledge*smoothstep(.042,.068,down);
      vec3 tangent=vec3(-dir.y,0.,dir.x);
      vec3 filmN=normalize(mix(n,baseN,.76)+tangent*((grain-.5)*.18+bead*tilt*.48+flowSlope*.85));
      filmN=normalize(filmN+beads*(tangent*q.x-vec3(0.,q.y,0.))*.93);
      vec3 curved=vec3(dir.x,0.,dir.y);
      filmN=normalize(mix(filmN,curved,.36*outside*max(0.,dot(baseN,curved))));
      vec3 viewDir=normalize(cameraPosition-barrelPos);
      vec3 ray=reflect(-viewDir,filmN);
      float grazing=pow(1.-clamp(dot(filmN,viewDir),0.,1.),4.);
      vec3 toFire=normalize(vec3(0.,.47,0.)-barrelPos);
      float warm=pow(max(0.,dot(ray,toFire)),18.);
      float window=pow(max(0.,dot(ray,normalize(vec3(.21,.48,-1.)))),16.);
      float sky=smoothstep(.06,.97,ray.y);
      vec3 reflected=vec3(.33,.51,.78)*roomLight*(.105+.81*sky+window);
      reflected+=vec3(1.,.31,.063)*hearth*(warm*.36+.023*max(0.,dot(filmN,toFire)));
      // Project the reflection onto the vertical plume through the hearth.
      // Sample the active simulation so folds in the reflected flame move.
      float travel=-dot(barrelPos.xz,ray.xz)/max(.01,dot(ray.xz,ray.xz));
      vec3 nearest=barrelPos+ray*travel;
      float lateral=dot(nearest.xz,normalize(vec2(-ray.z,ray.x)+.0001));
      vec2 flameUV=sourceUV+vec2(lateral,nearest.y-.10)/2.24;
      float fireImage=textureLod(plume,flameUV,0.).r;
      float gate=smoothstep(.0,.2,travel)*smoothstep(-.06,.14,nearest.y)
                 *(1.-smoothstep(1.35,1.88,nearest.y));
      reflected+=vec3(1.,.32,.055)*flameColor*emission*gate*min(1.,fireImage)*.62;

      // A clear film catches the barred windows across the room.
      vec2 wallHit=barrelPos.xy+ray.xy*((3.28+barrelPos.z)/max(.04,-ray.z));
      vec2 pane=vec2(abs(wallHit.x-.055)-2.345,wallHit.y-1.49);
      float arch=1.-smoothstep(.54,.78,length(vec2(pane.x,max(0.,pane.y))));
      arch*=smoothstep(-1.39,-1.12,pane.y)*smoothstep(.01,.14,-ray.z);
      float bars=.68+.16*cos(pane.x*52.)+.11*cos(pane.y*28.);
      reflected+=vec3(.29,.54,.81)*arch*bars*roomLight;
      outgoingLight*=1.-.36*lip;
      reflected*=mix(vec3(1.),vec3(.24,.15,.095),lip);
      float fresnel=.023+.977*pow(1.-max(0.,dot(filmN,viewDir)),5.);
      float specular=.043+grazing*.22+film*.63;
      float flow=max(stream,bead);
      outgoingLight+=reflected*mix(specular,.045+fresnel*.66,flow)*wet;
      float glint=pow(max(0.,dot(ray,normalize(vec3(.21,.48,-1.)))),54.);
      float pin=pow(max(0.,dot(ray,normalize(vec3(-.67,.52,.58)))),23.);
      outgoingLight+=pin*(beads+bead+abs(flowSlope))*vec3(.29,.139,.042)*hearth;
      float streak=pow(max(0.,dot(ray,normalize(vec3(-.58,.19,.79)))),35.);
      outgoingLight+=wet*film*roomLight*streak*vec3(.135,.22,.33)*(1.-lip);
      outgoingLight+=flow*vec3(.12,.17,.23)*roomLight*glint;
      outgoingLight+=diffuseColor.rgb*roomLight*.21;
      float reflectedFlame=pow(max(0.,dot(ray,normalize(vec3(-.92,.32,.28)))),32.);
      outgoingLight+=vec3(.122,.036,.004)*wet*film*reflectedFlame*hearth*(1.-lip);
      outgoingLight+=vec3(.074,.105,.14)*beads*(.09+sky*.67+grazing*.24);
      outgoingLight=mix(outgoingLight,diffuseColor.rgb*vec3(.16,.107,.067),hoopTop*.967);
      outgoingLight*=1.-.42*lip*ledge;
      outgoingLight+=vec3(.12,.045,.012)*(1.-lip*.76)*wet*(1.-.63*flow)*hearth*.13*max(0.,dot(filmN,toFire));
      #include <opaque_fragment>
    `);
  };
}
