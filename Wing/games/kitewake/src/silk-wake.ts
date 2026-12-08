/** Recent chassis poses keep the released silk on the driven line through an exit. */
interface WakePose { x:number;y:number;z:number;yaw:number }

export function createSilkWake(){
  const poses:WakePose[]=[];
  return {
    record(pose:WakePose){
      const last=poses[0];
      if(last){
        const travel=Math.hypot(pose.x-last.x,pose.y-last.y,pose.z-last.z);
        if(travel<.12)return;
        if(travel>8)poses.length=0;
      }
      poses.unshift(pose);
      if(poses.length>48)poses.pop();
    },
    point(distance:number,side:number,height:number){
      let head=poses[0],left=distance;
      for(let i=1;i<poses.length;i++){
        const back=poses[i],span=Math.hypot(head.x-back.x,head.y-back.y,head.z-back.z);
        if(left<=span){
          const t=left/span;
          const yaw=head.yaw+Math.atan2(Math.sin(back.yaw-head.yaw),Math.cos(back.yaw-head.yaw))*t;
          return {x:head.x+(back.x-head.x)*t+Math.cos(yaw)*side,
            y:head.y+(back.y-head.y)*t+height,z:head.z+(back.z-head.z)*t-Math.sin(yaw)*side};
        }
        left-=span;head=back;
      }
      const sx=Math.sin(head.yaw),cz=Math.cos(head.yaw);
      return {x:head.x-sx*left+cz*side,y:head.y+height,z:head.z-cz*left-sx*side};
    }
  };
}
