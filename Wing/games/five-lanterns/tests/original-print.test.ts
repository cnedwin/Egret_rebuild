import test from 'node:test';
import assert from 'node:assert/strict';
import { originals, originalPrint, printGate } from '../src/scenes/original-print.ts';

// Wing runs game rules in a source-only copy. Use two FNV-1a test vectors here.
// The studio integration suite separately verifies every original PNG from disk.
const ids = ['hello','world'];
originals.hello = [5,0x4f9f2cab];
originals.world = [5,0x37a3e893];
const png = (id:string) => Buffer.from(id);
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test('only a matching print accepts fitted details, including inline exports',async()=>{
  for(const id of ids) {
    const bytes=png(id);
    const url='data:image/png;base64,'+bytes.toString('base64');
    assert.equal(await originalPrint(id,url),true,id);
    assert.equal(await originalPrint(ids.find(other=>other!==id)!,url),false);
  }
});

test('same URL, dimensions and byte count do not authenticate replacement art',async t=>{
  let data:Buffer;
  let reads=0;
  t.mock.method(globalThis,'fetch',async()=>{ reads++; return new Response(data); });
  for(const id of ids) {
    const check=printGate(id);
    const url='assets/'+id+'.png?v=1';
    data=png(id);
    const before=reads;
    assert.equal(check(url),false);
    await settle();
    for(let i=0;i<240;i++)assert.equal(check(url),true);
    assert.equal(reads,before+1);
    data[data.length-1]^=1;
    assert.equal(check(url,true),false);
    await settle();
    assert.equal(check(url),false);
    assert.equal(reads,before+2);
  }
});

test('late matches, missing files and animation clips never enable old details',async t=>{
  let release!:(response:Response)=>void;
  const wait=new Promise<Response>(resolve=>{release=resolve;});
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    calls++;
    if(url==='old')return wait;
    throw new Error('unreadable');
  });
  const check=printGate(ids[0]);
  assert.equal(check('old'),false);
  assert.equal(check('new'),false);
  release(new Response(png(ids[0])));
  await settle();
  assert.equal(check('new'),false);
  assert.equal(check('actor.bones.json?revision=2'),false);
  assert.equal(await originalPrint(ids[0],''),false);
  assert.equal(await originalPrint(ids[0],'old',AbortSignal.abort()),false);
  assert.equal(calls,2);
});

test('a host-independent scope cancels the active fetch and releases its listener', async t => {
  const stops = new Set<() => void>();
  const signal = {
    aborted: false,
    addEventListener(_type: string, stop: () => void) { stops.add(stop); },
    removeEventListener(_type: string, stop: () => void) { stops.delete(stop); }
  };
  const requests: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', (_url: string, options: RequestInit) =>
    new Promise((_resolve, reject) => {
      const request = options.signal!;
      requests.push(request);
      request.addEventListener('abort', () => reject(new Error('cancelled')));
    }));
  const check = printGate(ids[0], signal);
  assert.equal(check('first.png'), false);
  assert.equal(check('next.png'), false);
  await settle();
  assert.equal(requests[0].aborted, true);
  assert.equal(stops.size, 1);
  signal.aborted = true;
  for (const stop of stops) stop();
  await settle();
  assert.equal(stops.size, 0);
  assert.equal(requests[1].aborted, true);
  assert.equal(check('late.png'), false);
  assert.equal(requests.length, 2);
});
