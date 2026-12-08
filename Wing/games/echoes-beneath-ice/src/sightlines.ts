export interface ViewPoint { x:number; y:number; z:number }
export interface StandingBounds { x:number; z:number; r:number; bottom:number; top:number }

/** 一闪的落点、身体半径和收脚后 0.35 秒可踏到的冰面。 */
export function landingRadius(player:{dodgeDistance:number; radius:number; speed:number}) {
    return player.dodgeDistance+player.radius+player.speed*.35;
}

/** 从镜头向一块水平圆盘发出的所有视线。截到柱身的高度后，检验圆锥截面与柱身是否相交。 */
function coversLanding(camera:ViewPoint, post:StandingBounds, x:number,y:number,z:number,radius:number) {
    const dx=x-camera.x,dz=z-camera.z,px=camera.x-post.x,pz=camera.z-post.z;
    const distanceSquared=dx*dx+dz*dz;
    const depth=-(px*dx+pz*dz);
    const margin=post.r*Math.sqrt(distanceSquared);
    if(depth < -margin || depth > distanceSquared+margin)return false;
    const dy=y-camera.y;
    let near=0,far=1;
    if (Math.abs(dy)<.0001) {
        if(camera.y<post.bottom || camera.y>post.top)return false;
    } else {
        const a=(post.bottom-camera.y)/dy,b=(post.top-camera.y)/dy;
        near=Math.max(0,Math.min(a,b));
        far=Math.min(1,Math.max(a,b));
        if(near>far)return false;
    }
    // 比较中心距的平方和两截面半径之和的平方，在这段深度上取最小值。
    const intersects=(t:number)=>(px+t*dx)**2+(pz+t*dz)**2 <= (post.r+t*radius)**2;
    if(intersects(near)||intersects(far))return true;
    const curvature=distanceSquared-radius*radius;
    if(curvature<=0)return false;
    const closest=(post.r*radius-px*dx-pz*dz)/curvature;
    return closest>near && closest<far && intersects(closest);
}

export function postOpacity(current:number, blocked:boolean, dt:number) {
    const target=blocked?0:1;
    const step=Math.max(0,dt)/(blocked?.10:.26);
    return current+Math.sign(target-current)*Math.min(Math.abs(target-current),step);
}

export function postObscuresDuel(camera:ViewPoint,post:StandingBounds,hx:number,hz:number,bx:number,bz:number,landing:number) {
    return coversLanding(camera,post,hx,.06,hz,landing) ||
        coversLanding(camera,post,hx,1.45,hz,.65) || coversLanding(camera,post,bx,1.65,bz,1.05);
}
