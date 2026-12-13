import { Splash } from './Splash.js';
import * as T from 'three';

const level = -0.033;
const up = new T.Vector3(0,1,0);
const rand = T.MathUtils.randFloat;

export class Quench {
  constructor(root, bath) {
    this.bath = bath;
    this.splash = new Splash(root,bath,level);
    this.tmp = new T.Object3D();
    this.dir = new T.Vector3();
    this.drops = new T.InstancedMesh(new T.SphereGeometry(1,10,8),new T.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader:`
        varying vec3 n,eye;
        void main(){
          vec4 world=modelMatrix*instanceMatrix*vec4(position,1.);
          eye=cameraPosition-world.xyz;
          n=transpose(inverse(mat3(modelMatrix*instanceMatrix)))*normal;
          gl_Position=projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader:`
        varying vec3 n,eye;
        void main(){
          vec3 norm=normalize(n);
          vec3 ray=reflect(-normalize(eye),norm);
          float edge=pow(1.-clamp(abs(dot(norm,normalize(eye))),0.,1.),3.);
          float sky=smoothstep(.62,1.,ray.y);
          float glint=pow(max(0.,dot(ray,normalize(vec3(-1.,.33,.27)))),21.);
          vec3 color=vec3(.014,.029,.041)+sky*vec3(.26,.39,.54)+glint*vec3(1.26,.44,.105);
          gl_FragColor=vec4(color+edge*vec3(.063,.097,.14),.29+.53*max(max(edge,sky),glint));
        }`
    }),160);
    this.drops.frustumCulled=false;
    this.drops.renderOrder=4;
    root.add(this.drops);
    // Direction around the barrel, distance down the staves and film width.
    this.trails=Array.from({length:22},()=>new T.Vector4());
    this.reset();
  }

  reset(){
    this.splash.reset();
    this.streams=[];
    this.nextRun=rand(.15,.44);
    for(const trail of this.trails) trail.set(0,0,0,0);
    for(let i=0;i<6;i++)this.startRun(rand(0,Math.PI*2),rand(.48,1.2),rand(.03,.58));
    this.bubbles=[];
    this.vapor=0;
    this.air=[];
    this.drops.count=0;
    this.film=[];
    this.runoff=0;
    this.nextBead=.65;
    this.wet=0;
    this.bead=0;
    this.draining=0;
    this.lift=0;
    this.spray=0;
    this.prevX=this.bath;
    this.bursts=0;
    this.splats=[];
  }

  startRun(angle,amount,distance=0){
    const trail=this.trails.find(t=>t.w===0);
    if(!trail)return;
    trail.set(Math.cos(angle),Math.sin(angle),distance,amount);
    this.streams.push({trail,amount,age:0,speed:rand(.24,.56)*Math.sqrt(amount),
      stop:amount>.72 ? .868 : rand(.22,.77),pause:0});
  }

  updateRuns(dt){
    this.nextRun-=dt;
    if(this.nextRun<=0){
      const angle=rand(0,Math.PI*2);
      this.startRun(angle,rand(.43,1.32));
      if(Math.random()<.38)this.startRun(angle+rand(.046,.14),rand(.39,.72));
      this.nextRun=rand(.21,.83);
    }
    for(let i=this.streams.length-1;i>=0;i--){
      const run=this.streams[i], t=run.trail;
      if(t.z>=run.stop){
        run.age+=dt;
        t.w=run.amount*(1-T.MathUtils.smoothstep(run.age,0,3.6));
        if(run.age>=3.6)this.streams.splice(i,1);
        continue;
      }
      const before=t.z;
      run.pause-=dt;
      if(run.pause<=0)t.z+=dt*run.speed*(1+.22*Math.sin(t.z*47+12*t.x));
      const arc=Math.atan2(t.y,t.x);
      const angle=arc+.012*Math.sin(t.z*23+arc*7)+.004*Math.sin(t.z*67+arc*18);
      const c=Math.cos(angle),s=Math.sin(angle);
      let radius=.489/Math.cos(arc-Math.round(arc*13/Math.PI)*Math.PI/13);
      for(const lip of [.138,.514,.809]){
        if(t.z>lip-.059 && t.z<lip)radius=.498;
        if(before<lip && t.z>=lip){
          run.pause=rand(.045,.24);
          if(Math.random()<.38){
            this.air.push({x:this.bath+c*.504,y:level+.045-lip,z:s*.504,
              vx:c*.046,vy:-.08,vz:s*.046,r:.0048*run.amount});
          }
        }
      }
      this.draw(this.bath+c*radius,.012-t.z,s*radius,.0065*run.amount,run.pause>0?1.16:1.76);
    }
  }

  draw(x,y,z,r,stretch,vx=0,vy=1,vz=0){
    if(this.drops.count>=160)return;
    const obj=this.tmp;
    obj.position.set(x,y,z);
    obj.scale.set(r,r*stretch,r);
    obj.quaternion.setFromUnitVectors(up,this.dir.set(vx,vy,vz).normalize());
    obj.updateMatrix();
    this.drops.setMatrixAt(this.drops.count++,obj.matrix);
  }

  update(dt,blade,waves,depth,heat){
    const {x,y}=blade.position;
    const delta=depth-waves.lastDepth;
    const speed=Math.min(2.6,Math.abs(delta)/Math.max(dt,.001));
    const vx=T.MathUtils.clamp((x-this.prevX)/Math.max(dt,.001),-2,2);
    this.prevX=x;
    this.splash.update(dt);
    this.drops.count=0;
    this.updateRuns(dt);
    if(depth>0){
      this.wet=Math.max(this.wet,depth);
      this.bead=0;
      this.draining=0;
      // Fast entry throws short, uneven jets from both sides. Only the
      // leading drops have enough range to clear the rim.
      if(delta>0 && depth<.32 && speed>.8){
        this.bursts+=delta*(speed-.8)*35;
        while(this.bursts>=1 && this.air.length<119){
          this.bursts--;
          const a=rand(0,2*Math.PI);
          const dx=Math.cos(a),dz=Math.sin(a);
          const reach=rand(.81,1.45)*speed;
          const lift=rand(.93,1.48)*speed;
          const radial=Math.min(depth*.32,.077);
          const px=x+dx*radial,pz=dz*.032;
          this.splash.launch(px,pz,a,reach,lift);
          waves.impulse(px-this.bath,-pz,1.95,-.057);
          for(let j=0;j<5;j++){
            const f=1-j*.106;
            const spread=rand(-.26,.26);
            this.air.push({
              x:px,y:level+.012,z:pz,
              vx:reach*f*(dx-spread*dz),vz:reach*f*(dz+spread*dx),
              vy:lift*f+rand(-.075,.075),r:rand(.0035,.0072)
            });
          }
        }
      }
      this.spray+=Math.abs(delta)*(delta>0?52:15)*speed*Math.exp(-depth*4)+heat*22;
      while(this.spray>=1 && this.air.length<130){
        this.spray--;
        const a=rand(0,Math.PI*2);
        const v=rand(.18,.52)*(.55+speed*.42);
        const dx=Math.cos(a), dz=Math.sin(a);
        this.air.push({
          x:x+dx*Math.min(.095,depth*.42),y:level+.007,z:.032*dz,
          vx:v*dx,vy:rand(.42,1.32)*(.54+.46*speed),vz:v*dz,r:rand(.002,.006)
        });
      }
    }
    // Heat lost while submerged controls nucleation. A cold blade only
    // displaces water and cannot keep generating vapor.
    this.vapor+=Math.max(heat,0)*125;
    while(this.vapor>=1){
      this.vapor--;
      if(this.bubbles.length>=52) continue;
      const a=rand(0,Math.PI*2);
      const w=Math.min(.09,.32*depth);
      this.bubbles.push({
        x:x+Math.cos(a)*(w+.014), z:Math.sin(a)*.032,
        vx:Math.cos(a)*rand(.06,.21), vz:Math.sin(a)*rand(.05,.23),
        r:rand(.002,.007),age:0,life:rand(.06,.28)
      });
    }
    for(let i=this.bubbles.length-1;i>=0;i--){
      const b=this.bubbles[i];
      b.age+=dt;
      b.x+=dt*b.vx;
      b.z+=dt*b.vz;
      const u=b.x-this.bath;
      if(b.age>=b.life || Math.hypot(u,b.z)>.43){
        waves.impulse(u,-b.z,1.18,-b.r*2.4);
        this.bubbles.splice(i,1);
        continue;
      }
      const r=b.r*Math.sqrt(b.age/b.life);
      this.draw(b.x,level+waves.heightAt(u,-b.z),b.z,r,.83);
    }

    // Leave water on newly exposed steel, proportional to the length withdrawn.
    this.lift=T.MathUtils.damp(this.lift,delta<0 ? speed : 0,12,dt);
    if(delta<0){
      this.runoff-=delta*(49+24*speed);
      while(this.runoff>=1 && this.film.length<60){
        this.runoff--;
        const side=Math.random()<.5?-1:1;
        this.film.push({
          h:rand(depth,waves.lastDepth), across:side*(Math.random()<.65?1:.22),
          face:Math.random()<.5?-1:1, v:rand(.04,.18), r:rand(.003,.0075),
          remaining:rand(.13,.64)
        });
      }
    }
    const cos=Math.cos(blade.rotation.y), sin=Math.sin(blade.rotation.y);
    for(let i=this.film.length-1;i>=0;i--){
      const f=this.film[i];
      f.v+=1.35*dt;
      f.h-=f.v*dt;
      f.remaining-=dt;
      if(f.h<=depth){
        this.film.splice(i,1);
        continue;
      }
      const width=Math.min(.074,f.h*.31)+.032*Math.max(0,f.h-.24);
      const edge=Math.abs(f.across)>.8;
      const u=width*f.across, z=f.face*(edge ? .002 : .26*width);
      const px=x+cos*u+sin*z, py=y+f.h, pz=cos*z-sin*u;
      if(f.remaining>0){
        this.draw(px,py,pz,f.r,1.7+f.v*2.8,f.h<.24?.31*f.across:0,1,0);
      }else{
        this.air.push({x:px,y:py,z:pz,vx:vx*.72+f.across*rand(.025,.14),
          vy:-f.v,vz:f.face*rand(.04,.18),r:f.r});
        this.film.splice(i,1);
      }
    }
    if(depth===0 && this.wet>0 && y>level){
      // Thin streams break into drops within the first half second. The
      // available water scales with the length actually submerged.
      if(this.draining===0){
        for(const side of [-1,1]){
          const count=Math.min(11,Math.floor(this.wet*16*Math.min(1,this.lift)));
          for(let j=0;j<count;j++){
            const h=.022+j*.018;
            this.air.push({
              x:x+side*h*.32,y:y+h,z:rand(-.009,.012),
              vx:vx*.63+side*rand(.015,.12),vy:rand(-.41,-.19)-.035*(count-j),
              vz:rand(-.085,.085),r:rand(.004,.007)
            });
          }
        }
      }
      this.draining+=dt;
      // Drain the fuller quickly at first, then let individual beads gather.
      this.bead+=dt*(1.9+20*this.wet+17*this.wet*Math.exp(-this.draining*4));
      const fill=Math.min(1,this.bead/this.nextBead);
      const r=.0105*Math.sqrt(fill);
      if(r>0) this.draw(x,y-r,0,r,1+fill*1.16);
      if(fill===1){
        this.air.push({x,y:y-.019,z:0,vx:vx*.68+rand(-.045,.045),
          vy:rand(-.38,-.1),vz:rand(-.065,.065),r:rand(.006,.009)});
        this.wet=Math.max(0,this.wet-rand(.029,.046));
        this.bead-=this.nextBead;
        this.nextBead=rand(.72,1.3);
      }
    }
    for(let i=this.air.length-1;i>=0;i--){
      const p=this.air[i];
      const radius=Math.hypot(p.x-this.bath,p.z);
      p.x+=p.vx*dt;
      p.z+=p.vz*dt;
      p.y+=p.vy*dt-4.905*dt*dt;
      p.vy-=9.81*dt;
      const nextRadius=Math.hypot(p.x-this.bath,p.z);
      // A low jet wets the lip. Drops landing on the wooden rim feed
      // a larger run on the outside. Higher jets pass cleanly over it.
      const strikesRim=radius>=.445 && radius<.495 && p.y<=.012 && p.vy<0;
      if(strikesRim || (radius<.445 && nextRadius>=.445 && p.y<.073)){
        this.startRun(Math.atan2(p.z,p.x-this.bath),p.r*165);
        if(strikesRim){
          this.air.splice(i,1);
          continue;
        }
      }
      // Clip droplets that strike the staves instead of clearing the lip.
      if(radius<.445 && nextRadius>=.445 && p.y<.018){
        waves.impulse((p.x-this.bath)*.42/nextRadius,-p.z*.42/nextRadius,1.65,-.042);
        this.air.splice(i,1);
        continue;
      }
      const inBath=nextRadius<.445;
      const surface=inBath ? level+waves.heightAt(p.x-this.bath,-p.z) : level;
      if(p.y<=surface && inBath && p.vy<=0){
        waves.impulse(p.x-this.bath,-p.z,1.72,-Math.min(.073,p.r*p.r*420*Math.abs(p.vy)));
        // A falling bead occasionally throws a smaller drop back up.
        if(p.r>.006 && p.vy<-1.9 && Math.random()<.55){
          p.y=surface;
          p.r*=.46;
          p.vy=-p.vy*rand(.19,.34);
          p.vx=rand(-.21,.21);
          p.vz=rand(-.21,.21);
        } else this.air.splice(i,1);
      } else if(p.y<-.848){
        if(Math.hypot(p.x-this.bath,p.z)>.50){
          this.splats.push({x:p.x,z:p.z,age:0,r:p.r});
        }
        this.air.splice(i,1);
      }
      else this.draw(p.x,p.y,p.z,p.r,1+.32*Math.abs(p.vy),p.vx,p.vy,p.vz);
    }
    for(let i=this.splats.length-1;i>=0;i--){
      const p=this.splats[i];
      p.age+=dt;
      if(p.age>.37){
        this.splats.splice(i,1);
        continue;
      }
      const r=p.r*(2+11*p.age)*(1-p.age/.38);
      this.draw(p.x,-.849,p.z,r,.11);
    }
    this.drops.instanceMatrix.needsUpdate=true;
  }
}
