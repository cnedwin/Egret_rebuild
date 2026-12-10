export const theme = {
  palette: { primary: 0xb53324, onPrimary: 0xfff4d9, secondary: 0x16354e,
    onSecondary: 0xf1f6f5, danger: 0x8b383c, onDanger: 0xfff6ed,
    surface: 0x0a192d, onSurface: 0xfff8e7, muted: 0xbad6e2 },
  font: { display: 46, title: 32, body: 24, caption: 21 },
  radius: 3, height: { primary: 92, secondary: 76, text: 76 }
};

export function phoneTheme(scale:number) {
  const {font,height}=theme;
  const touch=Math.ceil(44/scale), caption=Math.ceil(12/scale);
  return {...theme,font:{...font,body:Math.max(font.body,Math.ceil(14/scale)),caption:Math.max(font.caption,caption)},
    height:{primary:Math.max(height.primary,Math.ceil(touch*1.2)),secondary:Math.max(height.secondary,touch),text:Math.max(height.text,touch)}};
}

export const shoreLabelWidth=(english:boolean)=>english?212:132;

export function duelButtonSize(radius:number,primary:boolean,stick:boolean,touch:number) {
  return Math.max(touch,primary?104:stick?76:radius*2);
}

const CLOSING = /^[，。、；：！？）」』》]/;
/**
 * Lines of at most `width` characters: English breaks between words, Chinese between any two characters. A Chinese
 * line never opens with closing punctuation, and a last line is never left with one or two characters on its own.
 */
export function wrapText(text:string,width:number,english:boolean) {
  const tokens=english?text.split(' '):Array.from(text),lines:string[]=[];
  let line='';
  for(const token of tokens){
    const candidate=line+(line&&english?' ':'')+token;
    if(candidate.length<=width || !line){line=candidate;continue;}
    if(!english && CLOSING.test(token) && Array.from(line).length>1){
      // The mark takes the character before it to the next line.
      const chars=Array.from(line);
      lines.push(chars.slice(0,-1).join(''));
      line=chars.at(-1)!+token;
    }else{lines.push(line);line=token;}
  }
  if(line)lines.push(line);
  if(lines.length>1){
    const last=lines.length-1;
    if(english){
      const parts=lines[last-1].split(' ');
      if(lines[last].length<3 && parts.length>1 && parts.at(-1)!.length+1+lines[last].length<=width){
        lines[last]=parts.pop()+' '+lines[last];
        lines[last-1]=parts.join(' ');
      }
    }else{
      const previous=Array.from(lines[last-1]),current=Array.from(lines[last]);
      while(previous.length>1 && current.length<width && (current.length<3 || CLOSING.test(current[0])))
        current.unshift(previous.pop()!);
      lines[last-1]=previous.join('');lines[last]=current.join('');
    }
  }
  return lines.join('\n');
}
