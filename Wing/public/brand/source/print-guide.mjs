import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.EGRET_PLAYWRIGHT_PATH||'playwright')
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--allow-file-access-from-files']})
try{
 const page=await browser.newPage({viewport:{width:1123,height:794},deviceScaleFactor:1})
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('requestfailed',r=>errors.push(r.url()+' '+r.failure()?.errorText))
 await page.goto(pathToFileURL(path.join(root,'brand-guide.html')).href,{waitUntil:'load'})
 await page.emulateMedia({media:'print'})
 const result=await page.evaluate(async()=>{
  await document.fonts.ready
  await Promise.all([...document.images].map(i=>i.decode()))
  const pages=[...document.querySelectorAll('section.page')]
  const missing=[...document.images].filter(x=>!x.complete||!x.naturalWidth).map(x=>x.src)
  const data=pages.map((s,i)=>{
   const r=s.getBoundingClientRect()
   const outside=[...s.children].filter(x=>x.getBoundingClientRect().bottom>r.bottom+1||x.getBoundingClientRect().top<r.top-1).map(x=>x.className)
   return {index:i+1,height:s.clientHeight,width:s.clientWidth,scrollHeight:s.scrollHeight,scrollWidth:s.scrollWidth,outside}
  })
  return {pages:data,missing,images:document.images.length}
 })
 if(errors.length||result.missing.length||result.pages.length!==8)throw new Error(JSON.stringify({errors,result}))
 await page.pdf({path:path.join(root,'brand-guide.pdf'),printBackground:true,preferCSSPageSize:true,displayHeaderFooter:false,margin:{top:0,left:0,bottom:0,right:0}})
 fs.writeFileSync(path.join(root,'qa','guide-browser-qa.json'),JSON.stringify({...result,errors},null,2))
 console.log(JSON.stringify({...result,errors}))
}finally{await browser.close()}
