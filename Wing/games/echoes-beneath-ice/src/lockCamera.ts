interface Framing {
    hx:number; hz:number; bx:number; bz:number; height:number; yaw:number; pitch:number;
    title:boolean; gauge:boolean; reveal:number; tideX?:number; bellOnPhone?:boolean;
    bell?:{x:number;z:number;keeperYaw:number;leaping?:boolean;grip?:{x:number;z:number};
        elbow?:{x:number;z:number};chest?:{x:number;z:number};roof?:{x:number;z:number};shell?:{x:number;z:number};
        tip?:{x:number;z:number}};
}
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const angleDelta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

/** 钟架定背景轴，近身时在其左右寻找能同时露出执槌手与剑客的视线。 */
function hallBearing(f:Framing,previous:number,initial:boolean){
    const bell=f.bell!,dx=f.hx-f.bx,dz=f.hz-f.bz;
    const back=Math.atan2((f.hx+f.bx)*.5-bell.x,(f.hz+f.bz)*.5-bell.z);
    const facingX=Math.sin(bell.keeperYaw),facingZ=Math.cos(bell.keeperYaw);
    // 持槌右手在本地 -X，背钟在本地 -Z。把两个剪影投到候选镜头的水平轴上。
    const handX=bell.grip?bell.grip.x-f.bx:-.99*facingZ+.39*facingX;
    const handZ=bell.grip?bell.grip.z-f.bz:.99*facingX+.39*facingZ;
    const shellX=bell.shell?bell.shell.x-f.bx:-.58*facingX,shellZ=bell.shell?bell.shell.z-f.bz:-.58*facingZ;
    const near=f.bellOnPhone && Math.hypot(dx,dz)<3 && !f.title && !bell.leaping && !f.reveal;
    const elbowX=bell.elbow?bell.elbow.x-f.bx:-.92*facingZ+.19*facingX;
    const elbowZ=bell.elbow?bell.elbow.z-f.bz:.92*facingX+.19*facingZ;
    const chestX=bell.chest?bell.chest.x-f.bx:dx,chestZ=bell.chest?bell.chest.z-f.bz:dz;
    let best=back,score=-Infinity;
    // 近身时可转到交锋轴两侧；肩胸与整截前臂之间要留一道可见的冰面。
    const limit=near?18:5;
    for(let n=-limit;n<=limit;n++){
        const offset=n*.17,angle=back+offset+f.yaw,ux=Math.cos(angle),uz=-Math.sin(angle);
        const footGap=Math.abs(dx*ux+dz*uz);
        const shellGap=Math.abs((dx-shellX)*ux+(dz-shellZ)*uz);
        const handGap=Math.abs((dx-handX)*ux+(dz-handZ)*uz);
        const handSide=-Math.sin(angle)*facingZ+Math.cos(angle)*facingX;
        let value=Math.min(footGap,1.35)+Math.min(shellGap,1.42)+Math.min(handGap,1.05)
            +.58*handSide-.50*Math.abs(offset)-(initial?0:.38*Math.abs(angleDelta(angle,previous)));
        if(near){
            // 在胸高处作透视投影，保留手、肘的左右次序，以免二者分居剑客两侧也误算作露出。
            const radius=f.bellOnPhone?8.9:7.4;
            const across=(x:number,z:number)=>((x-dx*.5)*ux+(z-dz*.5)*uz)*radius/
                (radius+(x-dx*.5)*uz-(z-dz*.5)*ux);
            const chest=across(chestX,chestZ),hand=across(handX,handZ),elbow=across(elbowX,elbowZ);
            const armGap=Math.max(Math.min(hand,elbow)-chest,chest-Math.max(hand,elbow));
            const penalty=(gap:number,needed:number)=>Math.max(0,needed-gap);
            value-=18*penalty(armGap,.81)+9*penalty(shellGap,1.17)+7*penalty(footGap,.83);
            const shell=across(shellX,shellZ);
            const behindShell=(elbowX-shellX)*Math.sin(angle)+(elbowZ-shellZ)*Math.cos(angle)<.32;
            if(behindShell)value-=9*penalty(Math.min(Math.abs(shell-hand),Math.abs(shell-elbow)),.76);
            if(bell.tip){
                const tip=across(bell.tip.x-f.bx,bell.tip.z-f.bz);
                value-=6*penalty(Math.abs(tip-hand),.48);
            }
            // 在同样清楚的角度中保住殿脊和持槌一侧。
            value-=2.4*Math.max(0,Math.abs(offset)-.85)+2*Math.max(0,-handSide);
        }
        if(value>score){best=angle;score=value;}
    }
    return best;
}

export function leapHeight(progress:number,calm:boolean) {
    const flight=(progress-.24)/.76;
    return flight>0&&flight<1?(calm?.38:1.20)*Math.sin(Math.PI*flight):0;
}

/** 镜头阻尼在极坐标中推进，目标由双人中点与本轮水势共同给出。 */
export function lockCamera() {
    let bearing=.43,viewBearing=bearing,radialDistance=9,camY=0,focusX=0,focusZ=0,viewTide=0,first=true;
    return {
        get bearing(){return viewBearing;},
        follow(f:Framing,dt:number,damping:number){
            const k=first?1:1-Math.exp(-dt/Math.max(.03,damping));
            const side=f.bell?hallBearing(f,bearing,first):Math.atan2(f.hx-f.bx,f.hz-f.bz)+(f.title?.72:1.36)+f.yaw;
            const closeRead=f.bellOnPhone && !f.bell?.leaping && Math.hypot(f.hx-f.bx,f.hz-f.bz)<3;
            const turn=closeRead&&!first?1-Math.exp(-dt/Math.max(.035,damping*.42)):k;
            first=false;
            bearing+=angleDelta(side,bearing)*turn;
            viewTide=lerp(viewTide,f.tideX===undefined?0:1,k);
            const separation=Math.hypot(f.bx-f.hx,f.bz-f.hz);
            const leapRoom=f.bell?.leaping?2.4+Math.max(0,f.height):0;
            const wide=1.8*f.reveal+viewTide*.75+(f.gauge?.68:0)+(f.bellOnPhone?1.5+leapRoom:0);
            const distance=Math.min(9.5,6.92+separation*.45+Math.max(0,f.height)*.46)+wide;
            const targetY=1.42+Math.max(0,f.height)*.65-.42*f.reveal+(f.bellOnPhone?.25:0);
            const closeLift=f.bell?Math.max(0,1-separation/3)*.045:0;
            const pitch=Math.max(.10,Math.min(.81,.24+closeLift+f.pitch+.145*f.reveal+.065*viewTide));
            const midX=(f.hx+f.bx)*.5,midZ=(f.hz+f.bz)*.5;
            const shift=f.tideX===undefined?0:Math.max(-.86,Math.min(.86,(f.tideX-midX)*.17));
            focusX=lerp(focusX,midX+(f.title?-.80*Math.cos(bearing):viewTide*shift),k);
            focusZ=lerp(focusZ,midZ+(f.title?.80*Math.sin(bearing):0),k);
            radialDistance=lerp(radialDistance,distance*Math.cos(pitch),k);
            camY=lerp(camY,targetY+distance*Math.sin(pitch),k);
            const sin=Math.sin(bearing),cos=Math.cos(bearing);
            // 补帧或水流将交锋点带离旧构图时，限制钟殿镜头的跟随滞后，给两侧触控留白。
            if(f.bell && !f.title){
                const dx=focusX-midX,dz=focusZ-midZ,lag=Math.hypot(dx,dz);
                const limit=(f.bellOnPhone?.075:.13)*radialDistance;
                if(lag>limit){
                    focusX=midX+dx*limit/lag;
                    focusZ=midZ+dz*limit/lag;
                }
            }
            let pan=0;
            if(closeRead && f.bell){
                const ridge=f.bell.roof??f.bell;
                const rx=ridge.x-focusX,rz=ridge.z-focusZ;
                const horizontal=cos*rx-sin*rz,depth=radialDistance-sin*rx-cos*rz;
                const margin=Math.max(0,Math.abs(horizontal)/Math.max(1,depth)-.58);
                pan=Math.sign(horizontal)*Math.min(1.05,margin*radialDistance);
            }
            // 钟殿为露出殿脊横移注视点，步向和提示取横移后的视线。
            viewBearing=bearing-Math.atan2(pan,radialDistance);
            return {x:focusX+sin*radialDistance,y:camY,z:focusZ+cos*radialDistance,
                focusX:focusX+cos*pan,focusY:targetY,focusZ:focusZ-sin*pan};
        }
    };
}
