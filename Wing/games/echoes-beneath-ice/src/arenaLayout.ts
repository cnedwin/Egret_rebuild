/** 舞台单位。下栏留在摇杆右侧、格挡键左侧，中英文按字宽分别留白。 */
export function compactDuelLayout(english:boolean,left:number,top:number,bottom:number) {
    const width=english?492:362;
    return {
        meters:{x:left+8,y:top+4,width:828,height:40},
        vitals:{x:left+9,y:top+49,width:258,height:98,resourceSize:24},
        cue:{x:430-width/2,y:bottom-45,width,height:38}
    };
}
