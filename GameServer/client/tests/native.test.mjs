// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createPlayerNetwork} from '../../../runtime-sdk/project/network.mjs';
import {createNativeGameTransport} from '../native.mjs';
import {createGameClient,RoomEvent} from '../index.mjs';

const url='wss://game.example.invalid/v1/socket';
const ok={webSocket:true,webSocketRedirects:'reject'};
const invitation={roomId:'session',game:'buzzer',ticket:'private'};
test('strict RSDK capability and secure endpoint precede any open',async()=>{
  for(const caps of [{}, {webSocket:false,webSocketRedirects:'reject'},{webSocket:true,webSocketRedirects:'platform-default'}]){
    await assert.rejects(createNativeGameTransport({capabilities:async()=>caps},url));
  }
  for(const invalid of ['ws://localhost/v1/socket',url+'?key=s',url+'#secret','wss://id@game.example.invalid/v1/socket',
    'wss://game..invalid/v1/socket','wss://-host/v1/socket','wss://game.invalid:65536/v1/socket']){
    await assert.rejects(createNativeGameTransport({capabilities:async()=>ok,connect(){}},invalid));
  }
});

test('actual RSDK adapter serializes text sends, acknowledges each read and releases the single pending receive',async t=>{
  const calls=[];
  const outgoing=[];
  let resolve;
  let inFlight=0;
  const network=createPlayerNetwork({async call(action,data){
    assert.equal(action,'network.request');
    calls.push(data.op);
    switch (data.op) {
      case 'capabilities': return ok;
      case 'open':assert.equal(data.url,url);assert.equal(data.allowText,true);break;
      case 'receive':return new Promise(r=>{resolve=r;});
      case 'close':resolve?.({done:true,code:1000});break;
      case 'sendText':{
        assert.equal(inFlight++,0);
        const command=JSON.parse(data.text);
        outgoing.push(command);
        await wait(5);
        inFlight--;
        const message=command.type==='join'
          ?{version:1,type:'view',roomId:'session',game:'buzzer',matchId:'m',seat:'p1',epoch:'1',seq:'1',view:{phase:'waiting',actions:['start'],round:0}}
          :{version:1,type:'receipt',commandId:command.commandId,epoch:'1',seq:'2',accepted:true};
        resolve({done:false,text:JSON.stringify(message),sequence:outgoing.length});
        break;
      }
      case 'ack':break;
      default:assert.fail(data.op);
    }
    return null;
  }});
  const client=createGameClient(await createNativeGameTransport(network,url));
  t.after(()=>client.dispose());
  const room=await client.joinRoom(invitation);
  const replies=await Promise.all(['a','b'].map(commandId=>room.sendCommand('start',{}, {commandId})));
  assert.ok(replies.every(row=>row.accepted));
  assert.deepEqual(outgoing.map(x=>x.type),['join','start','start']);
  assert.equal(calls.filter(x=>x==='ack').length,3);
  client.dispose();
  await wait(5);
  assert.equal(calls.filter(x=>x==='close').length,1);
});

test('throwing room observers report their causes without interrupting the native read loop',async t=>{
  let pending,opens=0,closes=0;
  const emit=frame=>pending.resolve({done:false,text:JSON.stringify(frame)});
  const view={version:1,type:'view',roomId:'session',game:'buzzer',matchId:'m',seat:'p1',
    epoch:'1',seq:'1',view:{phase:'waiting',actions:['start'],round:0}};
  const transport=await createNativeGameTransport({
    capabilities:async()=>ok,
    async connect(){
      opens++;
      return {
        receiveText(){pending=Promise.withResolvers();return pending.promise;},
        async sendText(text){
          const command=JSON.parse(text);
          if(command.type==='join') emit(view);
          else emit({version:1,type:'receipt',commandId:command.commandId,epoch:'1',seq:'3',accepted:true});
        },
        async close(){closes++;pending?.resolve({done:true});}
      };
    }
  },url);
  const client=createGameClient(transport);
  t.after(()=>client.dispose());
  const room=await client.joinRoom(invitation);
  const errors=[];
  const change=new Error('change failed'),receipt=new Error('receipt failed');
  room.on(RoomEvent.ERROR,event=>{errors.push(event.payload);});
  room.on(RoomEvent.CHANGE,()=>{throw change;},{once:true});
  room.on(RoomEvent.RECEIPT,()=>{throw receipt;},{once:true});
  emit({...view,seq:'2'});
  await wait(0);
  assert.equal(room.state,'ready');
  assert.equal(room.snapshot.seq,'2');
  assert.equal((await room.sendCommand('start',{}, {commandId:'start'})).accepted,true);
  await wait(0);
  assert.equal(room.state,'ready');
  assert.deepEqual(errors.map(error=>error.code),['ROOM_CHANGE_LISTENER_FAILED','ROOM_RECEIPT_LISTENER_FAILED']);
  assert.equal(errors[0].cause,change);
  assert.equal(errors[1].cause,receipt);
  emit({...view,seq:'4'});
  await wait(0);
  assert.equal(room.snapshot.seq,'4');
  assert.equal(opens,1);
  assert.equal(closes,0);
});

test('RSDK delivers terminal admission and replacement errors without reconnecting',async t=>{
  for(const code of ['INVALID_TICKET','SESSION_REPLACED']){
    const admitted=code==='SESSION_REPLACED';
    const joined=Promise.withResolvers(),terminal=Promise.withResolvers();
    const reads=[];
    let opens=0,closes=0;
    const network=createPlayerNetwork({async call(action,data){
      switch(data.op){
        case 'capabilities':return ok;
        case 'open':opens++;return null;
        case 'sendText':joined.resolve();return null;
        case 'receive':{
          await joined.promise;
          reads.push(data.ackSequence);
          const sequence=reads.length;
          if(admitted && sequence===1){
            const view={version:1,type:'view',roomId:'session',game:'buzzer',matchId:'m',seat:'p1',
              epoch:'1',seq:'1',view:{phase:'waiting',actions:['start'],round:0}};
            return {done:false,sequence,ackNext:true,text:JSON.stringify(view)};
          }
          if(sequence!==(admitted?2:1)) throw new Error('NETWORK_SOCKET_FAILED');
          if(admitted) await terminal.promise;
          return {done:false,sequence,ackNext:true,text:JSON.stringify({version:1,type:'error',error:code})};
        }
        case 'close':closes++;return null;
        default:assert.fail(data.op);
      }
    }});
    const client=createGameClient(await createNativeGameTransport(network,url));
    t.after(()=>client.dispose());
    const joining=client.joinRoom(invitation);
    if(admitted){
      const room=await joining;
      const errors=[];
      room.on(RoomEvent.ERROR,event=>{errors.push(event.payload.code);});
      terminal.resolve();
      await wait(0);
      assert.equal(room.state,'disconnected');
      assert.deepEqual(errors,[code]);
    } else await assert.rejects(joining,error=>error.code===code);
    assert.deepEqual(reads,admitted?[undefined,1]:[undefined]);
    assert.equal(opens,1);
    assert.equal(closes,1);
  }
});

test('late native handshake closes after scene disposal without sending a ticket',async()=>{
  const ready=Promise.withResolvers();
  let closes=0;
  const client=createGameClient(await createNativeGameTransport({
    capabilities:async()=>ok,connect:()=>ready.promise
  },url));
  const joining=client.joinRoom(invitation);
  await wait(0);
  client.dispose();
  ready.resolve({close:async()=>{closes++;}});
  await assert.rejects(joining);
  await wait(5);
  assert.equal(closes,1);
});
