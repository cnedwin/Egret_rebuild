/**
 * Stage units. The bottom line sits right of the stick and left of the dodge key, below the guard key. Each language
 * gets the width of its longest prompt: a second beat's dodge, "Beat 2 · Left stick ↗ + B · Dodge sideways". The English
 * vitals are wider for "Gather Glaze · STA +4.5".
 */
export function compactDuelLayout(english:boolean,left:number,top:number,bottom:number) {
    const width=english?548:432;
    return {
        meters:{x:left+8,y:top+4,width:828,height:40},
        vitals:{x:left+9,y:top+49,width:english?290:258,height:98,resourceSize:24},
        cue:{x:430-width/2,y:bottom-45,width,height:38}
    };
}
