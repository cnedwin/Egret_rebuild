// Stage voices are written like the rods and bodies: a small repertory of
// gestures. Each syllable carries an onset, a vowel trajectory and a pitch turn.
// Regenerate the bilingual, offline replacement takes with node tools/render-calls.mjs.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const rate = 22050, tau = Math.PI*2;
// Vocal tract resonances in Hz. A pair of symbols is a continuous diphthong.
const vowels = {
  a:[790,1280,2570], A:[720,1110,2470], e:[530,1900,2630], E:[660,1740,2570],
  i:[290,2330,2980], I:[410,2060,2660], o:[500,900,2530], O:[580,1000,2500],
  u:[310,830,2200], U:[405,1130,2300], y:[320,1680,2350], x:[480,1440,2510],
  r:[440,1350,1680], v:[430,1270,2540], N:[275,1050,2180], l:[370,1210,2670]
};
const consonants = {
  b:[.035,420,'stop'], p:[.072,750,'stop'], d:[.032,2600,'stop'], t:[.074,2700,'stop'],
  g:[.038,1600,'stop'], k:[.086,1650,'stop'], j:[.080,3260,'affricate'], q:[.105,3580,'affricate'],
  zh:[.079,2300,'affricate'], ch:[.105,2390,'affricate'], z:[.065,4400,'affricate'],
  f:[.083,2250,'fricative'], s:[.098,4770,'fricative'], sh:[.106,2410,'fricative'],
  h:[.054,1260,'fricative'], th:[.068,2720,'fricative'], dh:[.047,1700,'fricative'],
  m:[.065,250,'nasal'], n:[.057,320,'nasal'], ng:[.072,280,'nasal'], l:[.052,375,'liquid'],
  r:[.055,430,'liquid'], w:[.057,310,'liquid'], Y:[.055,315,'liquid']
};
const pitches = {
  '1':[1.13,1.15,1.13], '2':[.88,.98,1.23], '3':[.92,.76,.98],
  '4':[1.23,1.02,.78], '5':[.96,.95,.92], H:[1.06,1.15,1.03], L:[.96,.93,.91]
};
const bands = [75,105,155];
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=x=>Math.max(0,Math.min(1,x));

export function speak(phrase, profile) {
  const samples = [], filters = [[0,0],[0,0],[0,0]];
  let phase=0, seed=73451, prevNoise=0;
  const noise=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/2147483648-1;};
  const silence=seconds=>{for(let i=0;i<seconds*rate;i++) samples.push(0);};
  function periodic(hz) {
    phase=(phase+hz/rate)%1;
    // Derivative of an asymmetrical glottal opening and closing cycle.
    return phase<.39 ? .8*Math.sin(Math.PI*phase/.39)
      :phase<.65 ? -1.2*Math.sin(Math.PI*(phase-.39)/.26):0;
  }
  function voiced(tract1,tract2,seconds,contour,gain,joining=false) {
    const n=Math.round(seconds*rate);
    const res=bands.map(b=>Math.exp(-Math.PI*b/rate));
    for(let i=0;i<n;i++) {
      const t=i/n, glide=clamp((t-.1)/.76);
      const pitch=t<.5?mix(contour[0],contour[1],t*2):mix(contour[1],contour[2],t*2-1);
      const excitation=periodic(profile.hz*pitch*(1+.008*Math.sin(samples.length*tau*4.4/rate)))+.015*noise();
      let val=0;
      for(let b=0;b<3;b++){
        const freq=mix(tract1[b],tract2[b],glide)*profile.tract, r=res[b];
        const z=filters[b], step=tau*freq/rate;
        const out=2*r*Math.cos(step)*z[0]-r*r*z[1]+(1-r)*Math.sin(step)*excitation;
        z[1]=z[0];z[0]=out;
        val+=out*[3.1,2.0,1.4][b];
      }
      const env=Math.min(1,i/(rate*.009),(n-i)/(rate*(joining?.009:.020)));
      samples.push(Math.tanh(val*gain)*env);
    }
  }
  function consonant(symbol, ending=false) {
    const [length,hz,kind]=consonants[symbol]??[];
    if (!length) throw Error('Unknown consonant '+symbol);
    const d=length*(ending?.8:1);
    if (kind==='nasal'||kind==='liquid') {
      const target=kind==='nasal'?vowels.N:symbol==='w'?vowels.u:symbol==='Y'?vowels.i:symbol==='r'?vowels.r:vowels.l;
      voiced(target,target,d,[.95,.98,.95],kind==='nasal'?1.00:1.60,true);return;
    }
    const n=Math.round(d*rate),r=Math.exp(-Math.PI*(kind==='stop'?700:1250)/rate);
    let z1=0,z2=0;
    for(let i=0;i<n;i++){
      const t=i/n,raw=noise(), high=raw-.65*prevNoise;prevNoise=raw;
      const out=2*r*Math.cos(tau*hz/rate)*z1-r*r*z2+(1-r)*high; z2=z1;z1=out;
      const intensity=kind==='stop'?(t<.27?0:Math.exp(-7*(t-.27))):kind==='affricate'?(t<.12?0:1-.62*t):.87;
      const env=Math.min(1,i/(rate*.008),(n-i)/(rate*.012));
      samples.push((out*.9+high*.065)*env*intensity);
    }
  }
  silence(.025);
  for (const token of phrase.split(/\s+/)) {
    if(token==='|'){silence(.105);continue;}
    const [onset,vowel,ending,tone,ms]=token.split(':');
    if(onset!=='-') for(const c of onset.split('+'))consonant(c);
    const from=vowels[vowel[0]],to=vowels[vowel[1]||vowel[0]];
    if(!from||!to||!pitches[tone])throw Error('Invalid syllable '+token);
    voiced(from,to,Number(ms)/1000/profile.speed,pitches[tone],1.65);
    if(ending!=='-') for(const c of ending.split('+'))consonant(c,true);
    silence(.012);
  }
  silence(.045);
  let peak=.001;for(const x of samples)peak=Math.max(peak,Math.abs(x));
  const wav=Buffer.alloc(44+samples.length*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  for(let i=0;i<samples.length;i++)wav.writeInt16LE(Math.round(samples[i]*.78/peak*32767),44+i*2);
  return wav;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const rows=JSON.parse(fs.readFileSync(new URL('../tables.json',import.meta.url),'utf8')).voices.rows;
  for(const row of rows) for(const lang of ['zh','en']){
    fs.writeFileSync(new URL('../assets/'+row.id+'-'+lang+'.wav',import.meta.url),speak(row.phrasing[lang],row.delivery));
  }
}
