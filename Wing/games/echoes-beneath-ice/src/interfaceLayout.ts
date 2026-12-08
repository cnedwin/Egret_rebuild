export const theme = {
  palette: { primary: 0xf3bc72, onPrimary: 0x241a12, secondary: 0x284356,
    onSecondary: 0xf1f6f5, danger: 0x8b383c, onDanger: 0xfff6ed,
    surface: 0x10232e, onSurface: 0xecf4f1, muted: 0xb3c7ca },
  font: { display: 46, title: 32, body: 24, caption: 21 },
  radius: 8, height: { primary: 92, secondary: 76, text: 76 }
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
