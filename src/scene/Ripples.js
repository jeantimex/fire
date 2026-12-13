import * as T from 'three';

// Damped shallow waves on a circular domain. A zero normal derivative at
// the staves reflects incoming waves. Each texel spans about 9 mm.
const N=96;
const step=1/120;
export class Ripples {
  constructor(){
    this.h=new Float32Array(N*N);
    this.previous=new Float32Array(N*N);
    this.surface=new T.DataTexture(new Uint8Array(N*N*4),N,N);
    this.surface.magFilter=this.surface.minFilter=T.LinearFilter;
    this.cells=[];
    this.debt=0;
    this.lastDepth=0;
    this.lastX=0;
    const inside=(x,y)=>Math.hypot(x-47.5,y-47.5)<47.4;
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
      if(!inside(x,y))continue;
      const k=x+N*y;
      this.cells.push(k,inside(x-1,y)?k-1:k,inside(x+1,y)?k+1:k,
        inside(x,y-1)?k-N:k,inside(x,y+1)?k+N:k);
    }
    this.cells=new Int32Array(this.cells);
    this.update(0,0,0,0);
  }

  reset(){
    this.h.fill(0);
    this.previous.fill(0);
    this.lastDepth=this.lastX=this.debt=0;
    this.update(0,0,0,0);
  }

  // Match the displacement used by the water vertex shader.
  heightAt(x,y){
    const u=T.MathUtils.clamp((x/.896+.5)*N-.5,0,N-1.001);
    const v=T.MathUtils.clamp((y/.896+.5)*N-.5,0,N-1.001);
    const i=Math.floor(u), j=Math.floor(v), k=i+j*N;
    const mix=T.MathUtils.lerp;
    const a=mix(this.h[k],this.h[k+1],u-i);
    const b=mix(this.h[k+N],this.h[k+N+1],u-i);
    return T.MathUtils.clamp(mix(a,b,v-j)*335,-128,127)*.058/255;
  }

  impulse(x,y,width,amplitude){
    const cx=47.5+x*106,cy=47.5+y*106;
    const radius=3*width;
    for(let j=Math.max(1,Math.floor(cy-radius));j<Math.min(N-1,cy+radius);j++){
      for(let i=Math.max(1,Math.floor(cx-radius));i<Math.min(N-1,cx+radius);i++){
        const d=((i-cx)**2+(j-cy)**2)/(width*width);
        this.h[i+N*j]+=amplitude*(1-d)*Math.exp(-d);
      }
    }
  }

  update(dt,x,depth,boil,angle=0){
    const delta=depth-this.lastDepth;
    if(depth>0 || this.lastDepth>0){
      const dx=depth>0?x:this.lastX;
      const force=T.MathUtils.clamp(delta*1.35,-.085,.085);
      const width=Math.min(.082,depth*.32);
      const lateral=depth>0 && this.lastDepth>0 ? T.MathUtils.clamp((x-this.lastX)*2,-.06,.06) : 0;
      // Move water along both bevels, with less displacement above the taper.
      if(force || lateral) for(let i=-3;i<=3;i++){
        const along=width*i/3;
        const px=dx+along*Math.cos(angle),py=along*Math.sin(angle);
        const push=force*(.17+.47*Math.exp(-depth*6))+i*lateral*.22;
        this.impulse(px,py,2.45,push);
      }
      if(boil>0.001) this.impulse(dx+(Math.random()-.5)*.2,(Math.random()-.5)*.11,1.7,Math.min(boil*2,.14));
    }
    this.lastDepth=depth;
    this.lastX=x;
    this.debt+=dt;
    const c=this.cells;
    while(this.debt>=step){
      this.debt-=step;
      const h=this.h,next=this.previous;
      let sum=0;
      for(let i=0;i<c.length;i+=5){
        const k=c[i];
        const lap=h[c[i+1]]+h[c[i+2]]+h[c[i+3]]+h[c[i+4]]-4*h[k];
        next[k]=h[k]+.984*(h[k]-next[k])+.268*lap;
        sum+=next[k];
      }
      // Impulses clipped by the circular rim must not shift the whole pool.
      const mean=sum/(c.length/5);
      for(let i=0;i<c.length;i+=5) next[c[i]]-=mean;
      this.previous=h;
      this.h=next;
    }
    const h=this.h,data=this.surface.image.data;
    for(let i=0;i<c.length;i+=5){
      const k=c[i]*4;
      data[k]=T.MathUtils.clamp(128+465*(h[c[i+1]]-h[c[i+2]]),0,255);
      data[k+1]=T.MathUtils.clamp(128+465*(h[c[i+3]]-h[c[i+4]]),0,255);
      data[k+2]=T.MathUtils.clamp(128+335*h[c[i]],0,255);
      data[k+3]=255;
    }
    this.surface.needsUpdate=true;
  }
}
