import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const sharp=require(process.env.EGRET_SHARP_PATH||'sharp')
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const svgDir=path.join(root,'svg'),pngDir=path.join(root,'png')
fs.mkdirSync(pngDir,{recursive:true})
const files=fs.readdirSync(svgDir).filter(x=>x.endsWith('.svg')).sort()
const outputs=[]
for(const file of files){
  const inPath=path.join(svgDir,file)
  const name=file.replace(/\.svg$/,'')
  const opts=name.startsWith('egret7-mark-')?{height:1024}:name.includes('icon')&&!name.includes('favicon')?{width:512}:name.includes('favicon')?{width:64}:name.includes('compact-mark')?{width:512}:name.includes('wordmark')?{width:1600}:{width:1600}
  const target=path.join(pngDir,name+'.png')
  const {info}=await sharp(inPath,{density:144}).resize(opts).ensureAlpha().png().toFile(target).then(info=>({info}))
  outputs.push({file:path.relative(root,target).replaceAll('\\','/'),source:'svg/'+file,width:info.width,height:info.height,channels:info.channels})
}
for(const size of [16,24,32,48,64]){
  const inName='egret7-favicon.svg', target=path.join(pngDir,`egret7-favicon-${size}.png`)
  const info=await sharp(path.join(svgDir,inName),{density:144}).resize(size,size).ensureAlpha().png().toFile(target)
  outputs.push({file:'png/'+path.basename(target),source:'svg/'+inName,width:info.width,height:info.height,channels:info.channels})
}
for(const variant of ['egret7-icon','egret7-icon-dark']) for(const size of [96,128,180,192,256,512]){
  const inName=variant+'.svg', target=path.join(pngDir,`${variant}-${size}.png`)
  const info=await sharp(path.join(svgDir,inName),{density:144}).resize(size,size).ensureAlpha().png().toFile(target)
  outputs.push({file:'png/'+path.basename(target),source:'svg/'+inName,width:info.width,height:info.height,channels:info.channels})
}
fs.writeFileSync(path.join(root,'source','png-export-manifest.json'),JSON.stringify(outputs,null,2))
console.log('PNG exports:',outputs.length)
