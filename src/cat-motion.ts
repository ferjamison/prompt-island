// Approved bottom-edge motion study, drawn in its original 220 × 52 coordinates.
// This module only paints the decorative canvas; it never handles application input.
export function createCatMotion(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let ratio = 0;
  function resize() {
    const next = Math.max(2, devicePixelRatio || 1);
    if (ratio === next) return;
    ratio = next;
    canvas.width = Math.round(220 * ratio);
    canvas.height = Math.round(52 * ratio);
    ctx.setTransform(canvas.width / 220, 0, 0, canvas.height / 52, 0, 0);
  }
  const clamp=(x: number)=>Math.max(0,Math.min(1,x));
  const smooth=(x: number)=>{x=clamp(x);return x*x*(3-2*x)};
  const blend=(a: number,b: number,t: number)=>a+(b-a)*smooth(t);
  const path=(points: (context: CanvasRenderingContext2D) => void)=>{ctx.beginPath();points(ctx);ctx.stroke()};
  function leg(hx: number,hy: number,fx: number,fy: number,bend: number,alpha: number){
    // Two linked segments keep the paw on the ground during its supporting phase.
    const dx=fx-hx,dy=fy-hy,d=Math.max(.001,Math.hypot(dx,dy)),length=9.2;
    const reach=Math.min(d,2*length-.01),mid=Math.sqrt(Math.max(0,length*length-reach*reach/4));
    const kx=(hx+fx)/2+bend*(-dy/d)*mid,ky=(hy+fy)/2+bend*(dx/d)*mid;
    ctx.globalAlpha=alpha;path(p=>{p.moveTo(hx,hy);p.quadraticCurveTo(kx,ky,fx,fy);p.lineTo(fx+2.1,fy)});ctx.globalAlpha=1;
  }
  function pose(t: number){
    // Thirty-second sequence. Motion slows before every change of activity.
    let x=-68,walk=0,sit=0,lie=0,jump=0,face=1;
    if(t<1){}
    else if(t<6){x=-68+20*(t-1);walk=smooth((t-1)/.45)}
    else if(t<7){const q=t-6;x=32+20*q-10*q*q;walk=1-smooth(q)}
    else if(t<8.2){x=42}
    else if(t<9.3){x=42;sit=smooth((t-8.2)/1.1)}
    else if(t<11){x=42;sit=1}
    else if(t<12.2){x=42;sit=1-smooth((t-11)/1.2)}
    else if(t<12.7){x=42;sit=.45*smooth((t-12.2)/.5)}
    else if(t<13.4){const q=(t-12.7)/.7;x=blend(42,28,q);jump=Math.sin(Math.PI*q)*9;sit=.45*(1-smooth(q*4))}
    else if(t<14){x=28;sit=.35*Math.sin(Math.PI*(t-13.4)/.6)}
    else if(t<15.1){x=28;face=Math.cos(Math.PI*smooth((t-14)/1.1))}
    else if(t<16.1){const q=t-15.1;x=28-10*q*q;face=-1;walk=smooth(q)}
    else if(t<20.1){x=18-20*(t-16.1);face=-1;walk=1}
    else if(t<20.7){const q=(t-20.1)/.6;x=-62-12*q+6*q*q;face=-1;walk=1-smooth(q)}
    else if(t<21.8){x=-68;face=-1;lie=smooth((t-20.7)/1.1)}
    else if(t<25){x=-68;face=-1;lie=1}
    else if(t<26.4){x=-68;face=-1;lie=1-smooth((t-25)/1.4)}
    else if(t<27.5){x=-68;face=-Math.cos(Math.PI*smooth((t-26.4)/1.1))}
    return {x,walk,sit,lie,jump,face};
  }
  function draw(seconds: number){
    const t=((seconds%30)+30)%30,p=pose(t);ctx.clearRect(0,0,220,52);ctx.save();ctx.beginPath();ctx.roundRect(0,0,220,52,26);ctx.clip();ctx.fillStyle='#050507';ctx.fillRect(0,0,220,52);
    const breathe=Math.sin(seconds*2.6)*.25;
    ctx.save();ctx.translate(110+p.x,51-p.jump);ctx.scale(p.face,1);
    ctx.strokeStyle='#f4f5f7';ctx.lineWidth=1.15;ctx.lineCap='round';ctx.lineJoin='round';
    const bodyDrop=p.sit*3+p.lie*7,bob=Math.sin(seconds/0.86*Math.PI*4)*.4*p.walk;
    const backY=-14+bodyDrop+bob+breathe,frontY=-13+p.sit*.5+p.lie*6+bob;
    const phase=seconds/.86;
    function paw(root: number,offset: number){const q=((phase+offset)%1+1)%1;const stance=.62;
      if(q<stance)return {x:root+5-10*q/stance,y:0};
      const u=(q-stance)/(1-stance);return{x:root-5+10*smooth(u),y:-4*Math.sin(Math.PI*u)};
    }
    // Far legs are offset in time rather than moving in matching pairs.
    for(const [hx,offset,back,alpha] of [[-9,.52,true,.48],[8,.24,false,.48],[-9,0,true,1],[8,.76,false,1]] as const){
      const step=paw(hx,offset),rest=back?-10:10;
      let fx=rest+(step.x-rest)*p.walk,fy=step.y*p.walk;
      fx=blend(fx,back?-12:9,p.sit);fx=blend(fx,back?-13:15,p.lie);
      const hy=back?backY:frontY;
      if(p.jump>0){fx=blend(fx,hx+(back?-3:3),p.jump/9);fy-=p.jump*.22}
      leg(hx,hy+2,fx,fy,back?1:-1,alpha);
    }
    // Curved back and chest; sitting lowers the haunches instead of scaling the cat.
    path(c=>{c.moveTo(-12,backY+5);c.bezierCurveTo(-16,backY-4,-5,backY-7,5,frontY-4);c.quadraticCurveTo(10,frontY-4,12,frontY-8)});
    path(c=>{c.moveTo(-11,backY+6);c.quadraticCurveTo(-1,frontY+7,8,frontY+5);c.quadraticCurveTo(12,frontY+4,13,frontY-1)});
    // Alert triangular ears, small muzzle and a soft chin.
    const headDip=p.lie*1.4+Math.sin(seconds*1.3)*.25*(1-p.walk),headY=frontY-8+headDip;
    path(c=>{c.moveTo(10,headY+6);c.lineTo(9,headY-3);c.lineTo(13,headY);c.quadraticCurveTo(15,headY-1,17,headY);c.lineTo(20,headY-3);c.lineTo(20,headY+3);c.quadraticCurveTo(25,headY+6,20,headY+8);c.quadraticCurveTo(15,headY+10,12,headY+7)});
    const blink=(seconds%5.3)>5.13;
    path(c=>{c.moveTo(18,headY+4);c.lineTo(18+(blink?1.4:.2),headY+4)});
    ctx.lineWidth=.65;path(c=>{c.moveTo(21,headY+6);c.lineTo(24,headY+5);c.moveTo(21,headY+7);c.lineTo(24,headY+7.5)});ctx.lineWidth=1.15;
    const tailWave=Math.sin(seconds*2)*1.8*(1-p.lie*.65);
    path(c=>{c.moveTo(-13,backY+2);c.bezierCurveTo(-22,backY+1,-23,backY-9+tailWave,-20,backY-12+tailWave);c.quadraticCurveTo(-17,backY-15+tailWave,-17,backY-10+tailWave)});
    ctx.restore();ctx.restore();
  }

  let active = false;
  let frame = 0;
  let start = 0;
  function tick(now: number) {
    resize();
    draw((now - start) / 1000);
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    resize();
    draw(0);
    if (active && !calm.matches && !document.hidden) {
      start = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  calm.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', sync);
  sync();
  return {
    setActive(value: boolean) { active = value; sync(); },
    dispose() {
      cancelAnimationFrame(frame);
      calm.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('resize', sync);
    },
  };
}
