import { borrowRadius } from '../beacons.ts';
import { glow, reflection, shape, stroke, type Brush } from './harborPrint.ts';

const night='#051625',brass='#bb7538',rim='#ffe2a1',jade='#99f4e6';

export function beacon(c:Brush){
  c.translate(76,96);
  c.fillStyle='#051d287d';c.beginPath();c.ellipse(0,3,39,15,0,0,Math.PI*2);c.fill();
  // Leaded glass set into a verdigris bronze cage. The hollow diamond takes one star.
  for(let i=0;i<3;i++){
    const radius=26-i*4,y=3-i*4;
    c.beginPath();c.ellipse(0,y,radius,8,0,0,Math.PI*2);
    c.fillStyle=i===2?'#235159':night;c.fill();
    c.lineWidth=1.3;c.strokeStyle=i%2?brass:'#579493';c.stroke();
  }
  for(let i=-2;i<=2;i++)stroke(c,'#d39048',2,i*8,-3,i*9,6-Math.abs(i)*2);
  shape(c,night,-17,-2,-11,-24,-15,-45,15,-45,11,-24,17,-2);
  shape(c,'#21505d',-12,-40,12,-40,10,-18,-10,-18);
  for(const d of [-1,1]){
    stroke(c,brass,3,d*15,-41,d*11,-19,d*15,-4);
    stroke(c,rim,1,d*14,-39,d*10,-20);
    stroke(c,brass,1.6,d*20,-44,d*20,-29);
    shape(c,'#ebac59',d*20,-33,d*17,-28,d*23,-28);
  }
  shape(c,night,-25,-49,-16,-47,0,-60,16,-47,25,-49,19,-40,-19,-40);
  shape(c,'#327075',-20,-47,-11,-47,0,-57,9,-46,19,-46,8,-44,-10,-44);
  stroke(c,'#f1c680',1.5,-24,-48,-14,-45,14,-45,24,-48);
  stroke(c,brass,2,0,-65,0,-56);
  stroke(c,'#fde0a5',2,-15,-40,15,-40);
  stroke(c,brass,3,-13,-17,13,-17);
  stroke(c,jade,2,0,-37,7,-29,0,-20,-7,-29,0,-37);
  reflection(c,0,13,54,34,'#88e9ee');
}

export function invitation(c:Brush){
  c.translate(76,96);
  glow(c,0,-29,33,'#7efcfba8');
  shape(c,'#e5fffc',0,-36,5,-29,0,-22,-5,-29);
  c.strokeStyle='#9cfff3';c.lineWidth=1.6;
  for(let i=0;i<8;i++){
    const a=Math.PI*i/4;
    c.beginPath();c.arc(0,0,borrowRadius,a-.19,a+.19);c.stroke();
    stroke(c,'#f8df9c',2,(borrowRadius-6)*Math.cos(a),(borrowRadius-6)*Math.sin(a),
      (borrowRadius-2)*Math.cos(a),(borrowRadius-2)*Math.sin(a));
  }
}

export function firelight(c:Brush){
  c.translate(76,96);
  glow(c,0,-27,67,'#ff940cbc');
  glow(c,0,-28,35,'#ffca48cf');
  shape(c,'#ffac32',-11,-39,11,-39,9,-19,-9,-19);
  shape(c,'#ffffd2',-6,-20,-8,-28,1,-43,2,-32,6,-35,8,-24,5,-20);
  stroke(c,rim,1.5,-20,-40,20,-40);
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    stroke(c,'#fff3b3ae',1.4,13*Math.cos(a),-29+13*Math.sin(a),31*Math.cos(a),-29+31*Math.sin(a));
  }
  glow(c,0,10,42,'#ff922a61');
  reflection(c,0,6,69,52,'#ffe171');
}

// A slatted junk in profile. Its two sails have different cambers and reef points.
export function ferry(c:Brush){
  c.translate(141,126);
  for(let i=0;i<13;i++)stroke(c,'#aff9e687',1.2,-138+i*5,i*2,-52+i*4,2+i*.72);
  for(const [x,h,w] of [[-29,77,41],[26,113,58]]){
    stroke(c,night,3,x,0,x,-h);
    stroke(c,brass,1,x+2,-27,x+2,-h);
    stroke(c,'#c7b37e',.9,x,-h,x+54,-15);
    shape(c,'#d8572d',x,-h,x-30,-h+1,x-17,-h+5,x-32,-h+9,x,-h+7);
    const rib=(i:number)=>-h+12+(h-38)*i/6;
    const edge=(i:number)=>x-w*(.65+.35*Math.sin(i*.47));
    for(let i=0;i<6;i++){
      shape(c,i%2?'#9c3924':'#b34829',x+6,rib(i)-5,edge(i),rib(i)+8,edge(i+1),rib(i+1)+8,x+6,rib(i+1)-5);
      stroke(c,'#ffc16c',1.2,edge(i)-2,rib(i)+8,x+7,rib(i)-5);
      stroke(c,night,1.4,edge(i),rib(i)+8,edge(i+1),rib(i+1)+8);
    }
  }
  shape(c,night,-89,-31,-66,-17,42,-15,98,-29,76,-5,54,1,-61,1,-78,-11);
  stroke(c,'#e09244',2,-87,-29,-57,-14,43,-12,96,-27);
  stroke(c,brass,1.4,-74,-10,-51,-5,57,-5,85,-14);
  c.fillStyle=night;c.fillRect(-57,-32,86,19);
  shape(c,night,-68,-29,-48,-39,18,-39,41,-30);
  stroke(c,brass,2,-68,-29,39,-30);
  for(let i=0;i<9;i++){
    const x=i*9-51;
    glow(c,x,-23,14,'#ff921778');
    c.fillStyle=rim;c.fillRect(x,-27,5,9);
  }
  stroke(c,brass,2,72,-23,72,-50,90,-50,90,-44);
  for(const x of [-78,90]){
    glow(c,x,-38,27,'#ffad2ac3');
    c.fillStyle='#ffaa41';c.fillRect(x-5,-44,10,13);
    c.fillStyle='#fffee3';c.fillRect(x-2,-43,4,10);
    reflection(c,x,1,56,20,rim);
  }
  reflection(c,-8,2,49,98,'#ffc754');
  stroke(c,jade,1.5,-92,2,-53,1,41,4,84,-3);
}

export function bellwhale(c:Brush){
  const body=c.createLinearGradient(0,35,0,182);
  body.addColorStop(0,'#0b5060');body.addColorStop(.44,'#031627');body.addColorStop(1,'#0c414a');
  c.fillStyle=body;c.strokeStyle='#65dacc';c.lineWidth=2;
  c.beginPath();c.moveTo(14,108);
  c.bezierCurveTo(25,23,235,7,342,64);
  c.bezierCurveTo(438,108,509,110,548,89);
  c.bezierCurveTo(577,39,582,23,655,17);
  c.quadraticCurveTo(618,46,603,91);
  c.quadraticCurveTo(644,105,661,160);
  c.quadraticCurveTo(589,151,549,112);
  c.bezierCurveTo(481,110,418,142,310,146);
  c.bezierCurveTo(149,180,28,167,14,108);c.fill();c.stroke();
  for(let i=0;i<6;i++){
    c.beginPath();c.moveTo(18+i*3,110+i*4);
    c.bezierCurveTo(92,117+i*8,139,74+i*14,340,103+i*8);
    c.strokeStyle='#65dacb7d';c.lineWidth=1.4;c.stroke();
  }
  shape(c,night,203,104,267,119,382,209,306,198,220,155);
  stroke(c,jade,1.4,203,104,220,155,306,198,382,209);
  for(let i=0;i<3;i++){
    const x=211+i*41,y=40+i*9;
    shape(c,night,x-17,y,x-10,y-22,x,y-29,x+10,y-22,x+17,y);
    stroke(c,'#d6c586',2,x-15,y-3,x-10,y-21,x,y-26,x+10,y-21,x+15,y-3);
  }
  for(let i=0;i<49;i++){
    const x=46+i*10,y=72+Math.sin(i*.54)*7+Math.max(0,i-23)*1.25;
    c.fillStyle=i%4?'#7ec8ba':'#f7d18a';c.fillRect(x,y,i%4?2:5,2);
  }
  glow(c,108,91,29,'#55fffba2');
  shape(c,rim,91,91,111,87,124,90,109,96);
  for(let i=0;i<28;i++){
    const x=(i*127)%655,y=48+i*31%131;
    stroke(c,'#8ae7da6e',1,x,y,x+13+i,y-2);
  }
}
