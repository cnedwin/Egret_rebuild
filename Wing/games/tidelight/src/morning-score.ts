export type Voice = 'glass' | 'wood' | 'bow' | 'string';
export interface Note {beat:number; length:number; midi:number; voice:Voice; strength:number; pan:number}

/** Encode the selected chapter arrangement as stereo PCM. The engine mixer owns decoding,
 * playback and music-bus gain. Small, deterministic and independent of audio hardware. */
export function encodeScore(notes:Note[],tempo:number,rate=16000):Uint8Array {
  const beat=60/tempo, frames=Math.ceil(16*beat*rate);
  const left=new Float32Array(frames),right=new Float32Array(frames);
  for(const n of notes) {
    const start=Math.round(n.beat*beat*rate),length=Math.min(frames-start,Math.round(n.length*beat*rate));
    const pitch=440*2**((n.midi-69)/12),ampL=n.strength*Math.sqrt((1-n.pan)/2),ampR=n.strength*Math.sqrt((1+n.pan)/2);
    const ring=n.voice==='glass',bow=n.voice==='bow';
    const attack=bow ? .17 : ring ? .012 : .021,decay=bow ? .34 : ring ? 2.35 : 3.2;
    for(let i=0;i<length;i++){
      const t=i/rate, phase=2*Math.PI*pitch*t;
      const env=Math.min(1,t/attack)*Math.exp(-decay*t)*Math.min(1,(length-i-1)/(rate*.09));
      const fundamental=Math.sin(phase);
      const overtone=ring ? .24*Math.sin(2.01*phase)*Math.exp(-2.6*t)+.11*Math.sin(3.98*phase)*Math.exp(-5*t)
        : bow ? .16*Math.sin(2*phase)+.07*Math.sin(3*phase)
        : n.voice==='string' ? .33*Math.sin(2*phase)*Math.exp(-2*t)+.17*Math.sin(3*phase)*Math.exp(-3*t)
        : .27*Math.sin(2*phase)*Math.exp(-6*t);
      const value=env*(fundamental+overtone);
      left[start+i]+=value*ampL;right[start+i]+=value*ampR;
    }
  }
  const bytes=new Uint8Array(44+frames*4),view=new DataView(bytes.buffer);
  const text=(at:number,word:string)=>{for(let i=0;i<word.length;i++) bytes[at+i]=word.charCodeAt(i);};
  text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVE');text(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);
  text(36,'data');view.setUint32(40,frames*4,true);
  for(let i=0;i<frames;i++){
    view.setInt16(44+i*4,Math.round(32767*Math.max(-1,Math.min(1,left[i]))),true);
    view.setInt16(46+i*4,Math.round(32767*Math.max(-1,Math.min(1,right[i]))),true);
  }
  return bytes;
}
