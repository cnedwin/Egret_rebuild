import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ink=JSON.parse(fs.readFileSync(path.join(root,'source','ink-curves.json'),'utf8'))
const palette={ink:'#101820',teal:'#007F82',night:'#0B141B',lightTeal:'#65DCD1',paper:'#FFFFFF',soft:'#F2F7F7',muted:'#52636B'}
const fullD=ink.curves.map(c=>c.d).join(' ')
const monochrome={ink:palette.ink,teal:palette.ink},reverse={ink:palette.paper,teal:palette.lightTeal},color={ink:palette.ink,teal:palette.teal},white={ink:palette.paper,teal:palette.paper}
const graph=({teal})=>`
<g id="neural-links" fill="none" stroke="${teal}" stroke-linecap="round" stroke-linejoin="round">
  <path id="feather-spine-upper" d="M 335.8 274.9 C 346.7 320.7 393.5 346.0 430.3 371.6" stroke-width="7"/>
  <path id="feather-spine-lower" d="M 443.8 381.7 C 493.7 423.6 531.8 489.7 534.6 565.4" stroke-width="7"/>
  <path id="intelligence-branch" d="M 430.5 380.6 C 420.5 389.3 407.3 394.9 397.3 395.0" stroke-width="3.6"/>
  <path id="intelligence-leaf-link" d="M 385.9 390.7 C 379.8 384.8 375.6 378.8 371.5 375.1" stroke-width="3.4"/>
  <circle id="input-node" cx="333.5" cy="267" r="8.4" stroke-width="5.4"/>
  <circle id="core-node" cx="437" cy="376.3" r="8.4" stroke-width="5.4"/>
  <circle id="output-node" cx="535" cy="574" r="8.4" stroke-width="5.4"/>
  <circle id="inference-node" cx="391.5" cy="395" r="5.7" stroke-width="3.6"/>
  <circle id="context-node" cx="366.8" cy="371.3" r="5.1" stroke-width="3.4"/>
</g>`
const fullMark=(c)=>`<g id="heritage-mark"><path fill="${c.ink}" fill-rule="evenodd" d="${fullD}"/>${graph(c)}</g>`
const doc=(vb,label,body,extra='')=>`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-labelledby="logo-title" ${extra}>
<title id="logo-title">${label}</title>
${body}
</svg>
`
const save=(name,vb,label,body)=>fs.writeFileSync(path.join(root,'svg',name+'.svg'),doc(vb,label,body),'utf8')
save('egret7-mark-color','0 0 585 704','Egret 7 — heritage mark',fullMark(color))
save('egret7-mark-mono','0 0 585 704','Egret 7 — monochrome heritage mark',fullMark(monochrome))
save('egret7-mark-reverse','0 0 585 704','Egret 7 — heritage mark on dark backgrounds',fullMark(reverse))
save('egret7-mark-white','0 0 585 704','Egret 7 — white monochrome heritage mark',fullMark(white))
export {palette,fullMark,fullD,graph,save,doc,color,monochrome,reverse,white,root}
// Responsive mark: keep the exact upper brush silhouette and primary G/leg,
// replace the very fine handwritten tail letters with two uncomplicated feathers.
const compactD=ink.curves.filter((_,i)=>[0,1,6,7,8,9].includes(i)).map(c=>c.d).join(' ')
const compactMark=(c)=>`<g id="compact-heron">
  <path fill="${c.ink}" fill-rule="evenodd" d="${compactD}"/>
  <path fill="${c.ink}" d="M 451 409 C 482 438 516 489 530 552 C 536 578 534 608 526 627 C 513 590 495 561 472 536 C 442 502 416 468 404 434 C 434 458 459 487 480 519 C 468 476 459 439 451 409 Z"/>
  <path fill="${c.ink}" d="M 368 430 C 392 446 411 476 418 513 C 399 504 380 479 374 460 C 377 482 383 501 396 523 C 369 503 359 466 368 430 Z"/>
  <g fill="none" stroke="${c.teal}" stroke-linecap="round">
    <path d="M 338 277 C 352 321 393 347 427 369 M 447 384 C 492 422 530 490 539 560" stroke-width="12"/>
    <circle cx="333.5" cy="267" r="10.5" stroke-width="7.5"/>
    <circle cx="437" cy="376.3" r="12" stroke-width="7.5"/>
    <circle cx="539" cy="574" r="11" stroke-width="7.5"/>
  </g>
</g>`
const squareMark=(c)=>`<g transform="translate(59.5 0)">${compactMark(c)}</g>`
save('egret7-compact-mark','0 0 704 704','Egret 7 — compact mark, light backgrounds',squareMark(color))
save('egret7-compact-mark-reverse','0 0 704 704','Egret 7 — compact mark, dark backgrounds',squareMark(reverse))
save('egret7-icon','0 0 512 512','Egret 7 app icon',`<rect width="512" height="512" rx="96" fill="${palette.paper}"/><g transform="translate(79 41) scale(.61)">${fullMark(color)}</g>`)
save('egret7-icon-dark','0 0 512 512','Egret 7 app icon, dark',`<rect width="512" height="512" rx="96" fill="${palette.night}"/><g transform="translate(79 41) scale(.61)">${fullMark(reverse)}</g>`)
save('egret7-favicon','0 0 64 64','Egret 7 micro favicon',`<rect width="64" height="64" rx="12" fill="${palette.night}"/>
<path fill="${palette.paper}" d="M 5.5 19.8 L 19.7 11.4 C 24.1 5.4 30.4 4.0 35.3 7.1 C 40.4 10.1 44.2 15.8 52.6 15.5 C 48.3 19.6 43.3 19.0 38.7 16.3 C 41.3 24.1 38.0 29.9 30.8 32.7 C 25.2 35.0 23.0 38.6 24.8 42.2 C 27.1 46.8 33.8 47.1 39.8 43.3 C 46.4 45.5 51.6 50.4 56.2 58.2 C 48.7 57.9 42.1 54.4 36.6 49.4 C 28.2 53.4 19.1 50.5 16.5 44.3 C 12.9 35.8 19.4 29.8 27.8 26.1 C 34.1 23.4 35.0 16.6 30.7 13.3 C 27.6 10.9 23.9 11.1 20.6 14.8 Z"/>
<path fill="none" stroke="${palette.lightTeal}" stroke-width="3.6" stroke-linecap="round" d="M 39.6 40.7 C 46 44.0 51.5 50.1 55.3 55.3"/>
<circle cx="37.0" cy="39.5" r="3.5" stroke="${palette.lightTeal}" stroke-width="2.5" fill="none"/>
<circle cx="55.3" cy="55.3" r="2.2" fill="${palette.lightTeal}"/>`)
export {compactMark,squareMark}
const wordData=JSON.parse(fs.readFileSync(path.join(root,'source','wordmark-outlines.json'),'utf8'))
const wordPaths=(language,c)=>wordData[language].paths.map(g=>`<path id="${g.id}" fill="${g.role==='version'?c.teal:c.ink}" fill-rule="${g.fillRule}" d="${g.d}"/>`).join('\n')
const lockups={
  'horizontal-en':{vb:'0 0 700 216',language:'en',mark:'translate(18 13) scale(.27)',word:'translate(182 87) scale(.42)'},
  'horizontal-zh':{vb:'0 0 490 216',language:'zh',mark:'translate(18 13) scale(.27)',word:'translate(182 78) scale(.60)'},
  'stacked-en':{vb:'0 0 925 835',language:'en',mark:'translate(170 7)',word:`translate(${((925-wordData.en.width*.73)/2).toFixed(2)} 742) scale(.73)`},
  'stacked-zh':{vb:'0 0 685 850',language:'zh',mark:'translate(50 7)',word:`translate(${((685-wordData.zh.width)/2).toFixed(2)} 740)`}
}
const modes=[['',color],['-reverse',reverse],['-mono',monochrome],['-white',white]]
for(const [kind,l] of Object.entries(lockups)){
  for (const [suffix,c] of modes) {
    save('egret7-'+kind+suffix,l.vb,l.language==='zh'?'白鹭引擎 7':'Egret Engine 7',
      `<g transform="${l.mark}">${fullMark(c)}</g>
<g id="wordmark" transform="${l.word}">${wordPaths(l.language,c)}</g>`)
  }
}
for(const lang of ['en','zh']) for(const [suffix,c] of modes) {
  const w=wordData[lang].width
  save('egret7-wordmark-'+lang+suffix,`-12 -8 ${(w+24).toFixed(2)} 116`,lang==='zh'?'白鹭引擎 7':'Egret Engine 7',
    `<g id="wordmark">${wordPaths(lang,c)}</g>`)
}
console.log('SVG lockups generated:',fs.readdirSync(path.join(root,'svg')).filter(x=>x.endsWith('.svg')).length)
