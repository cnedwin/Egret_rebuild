// SPDX-License-Identifier: Apache-2.0
// A separate loopback listener. Never put operator credentials or the console
// on the game HTTP origin, or pass secrets through command-line arguments.
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {monitor} from './monitor.mjs';
import {mailTransport} from './mail.mjs';

const assets=new Map([
  ['/',['index.html','text/html']],
  ['/console.mjs',['console.mjs','text/javascript']],
  ['/console.css',['console.css','text/css']]
]);

async function bodyOf(req) {
  if(req.headers['content-type']!=='application/json') throw Error();
  let data='';
  req.setEncoding('utf8');
  for await (const part of req) {
    data+=part;
    if(data.length>2048) throw Error();
  }
  const obj=JSON.parse(data);
  if(!obj || typeof obj!=='object'||Array.isArray(obj))throw Error();
  return obj;
}

function target(port,key) {
  if(!Number.isInteger(port)||port<1||port>65535||!key || key.length<32)
    throw new Error('Set EGS_FLEET_PORT and EGS_ADMIN_KEY');
  return async (name,body) => {
    const res=await fetch('http://127.0.0.1:'+port+'/v1/admin/'+name,{
      method:body?'POST':'GET',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(name==='scale'?22000:5000)
    });
    if(!res.ok) {
      await res.body?.cancel();
      throw Object.assign(Error('Operator RPC rejected'),{status:res.status});
    }
    return res.json();
  };
}

export async function serve(env=process.env) {
  const password=env.EGS_CONSOLE_PASSWORD;
  if(!password||password.length<24||password.length>256||
     [env.EGS_ADMIN_KEY,env.EGS_SECRET,env.RESEND_API_KEY].includes(password))
    throw Error('Set an independent EGS_CONSOLE_PASSWORD (24–256 characters)');
  const sessions=new Map(),expected=Buffer.from(password);
  const pane=monitor(target(Number(env.EGS_FLEET_PORT??8787),env.EGS_ADMIN_KEY),mailTransport(env),Date.now,env.EGS_MAIL_ENABLED==='1');
  const port=Number(env.EGS_CONSOLE_PORT??8790);
  let attempts=0,windowStart=Date.now();
  let portInUse;
  const listener=createServer({requestTimeout:10000,headersTimeout:6000},async(req,res)=>{
    const host='127.0.0.1:'+portInUse;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'");
    function answer(status,body){
      res.writeHead(status,{'content-type':'application/json'});
      res.end(JSON.stringify(body));
    }
    const fail=(status,error)=>answer(status,{error});
    try{
      if(req.headers.host!==host || req.headers.origin && req.headers.origin!=='http://'+host)
        return fail(403,'local_only');
      if(req.url==='/favicon.ico'&&req.method==='GET'){res.writeHead(204);return res.end();}
      const asset=assets.get(req.url);
      if(asset && req.method==='GET'){
        const content=await readFile(new URL(asset[0],import.meta.url));
        res.writeHead(200,{'content-type':asset[1]+'; charset=utf-8'});
        return res.end(content);
      }
      const write=req.method==='POST';
      if(write && (req.headers.origin!=='http://'+host||req.headers['x-egs-console']!=='1'))
        return fail(403,'origin_required');
      const now=Date.now();
      for(const [k,end] of sessions)if(end<=now)sessions.delete(k);
      if(write&&req.url==='/api/login'){
        if(now-windowStart>=60000){attempts=0; windowStart=now;}
        if(++attempts>12)return fail(429,'try_later');
        const body=await bodyOf(req);
        const value=Buffer.from(typeof body.password==='string'?body.password:'');
        if(value.length!==expected.length||!timingSafeEqual(value,expected))
          return fail(401,'login_failed');
        const token=randomBytes(32).toString('hex');
        if(sessions.size>=8)sessions.delete(sessions.keys().next().value);
        sessions.set(token,Date.now()+3600000);
        return answer(200,{token});
      }
      const key=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if(!key||!sessions.has(key))return fail(401,'login_required');
      if(req.method==='GET'&&req.url==='/api/overview')return answer(200,pane.view());
      if(!write||!/^\/api\/(logout|config|scale|mail|test-mail|host-drain)$/.test(req.url))return fail(404,'unknown');
      const body=await bodyOf(req);
      if(req.url==='/api/logout'){sessions.delete(key);return answer(200,{});}
      const error=await pane.change(req.url.slice(5),body);
      return error?fail(409,error):answer(200,{});
    }catch{return fail(400,'invalid_request');}
  });
  listener.maxConnections=32;
  await pane.refresh();
  listener.listen(port,'127.0.0.1');
  await once(listener,'listening');
  portInUse=listener.address().port;
  const timer=setInterval(pane.refresh,3000);
  return {url:'http://127.0.0.1:'+listener.address().port,
    async close(){clearInterval(timer); sessions.clear();listener.close();listener.closeAllConnections();await once(listener,'close');}};
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const app=await serve();
  console.log('EGS console · '+app.url);
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>void app.close());
}
