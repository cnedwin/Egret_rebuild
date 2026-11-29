// SPDX-License-Identifier: Apache-2.0
import {createEngine, Sprite} from '@egret/engine';
import {createPlayerNetwork} from '@egret/native-player-network';

// The four squares show HTTPS, WSS, denied origin and canceled operation, in that
// order. Gray is not tested, green is success, red is a failed assertion.
// A developer passes their own controlled HTTPS and binary echo endpoints.
export function createNetworkProbe({httpsUrl, socketUrl} = {}) {
  return async function openGame(host) {
    const network = createPlayerNetwork(host.host);
    const engine = await createEngine({host});
    const scope = engine.createScope();
    const markers = [0,1,2,3].map(index => {
      const marker = scope.use(new Sprite());
      marker.x = 20 + index * 75;
      marker.y = 76;
      engine.stage.addChild(marker);
      return marker;
    });
    const paint = (index, color) => markers[index].graphics.clear().beginFill(color).drawRect(0,0,55,40).endFill();
    markers.forEach((_,index) => paint(index,0x89929b));
    // Beneath the WSS tile, the bars report connect, send and receive/compare.
    const socketStages = [0,1,2].map(index => {
      const marker = scope.use(new Sprite());
      marker.x = 95 + index * 19;
      marker.y = 121;
      engine.stage.addChild(marker);
      return marker;
    });
    const stage = (index, color) => socketStages[index].graphics.clear().beginFill(color).drawRect(0,0,15,8).endFill();
    socketStages.forEach((_,index) => stage(index,0x89929b));
    const run = (index, operation) => {
      Promise.resolve().then(operation).then(
        () => { if (!host.signal.aborted) paint(index,0x32c778); },
        () => { if (!host.signal.aborted) paint(index,0xc74b4b); });
    };
    // The explicit profile must omit this origin. No request is sent to it.
    run(2, async () => {
      try { await network.request('https://denied.invalid'); }
      catch (error) { if (error.message === 'NETWORK_INVALID_REQUEST') return; throw error; }
      throw new Error('Unexpected denied-origin success');
    });
    if (httpsUrl) run(0, async () => {
      const reply = await network.request(httpsUrl, {signal:host.signal});
      if (reply.status !== 200 || reply.bytes.length === 0) throw new Error('Invalid HTTPS echo');
    });
    if (socketUrl) run(1, async () => {
      let phase = 0, ws;
      const timeout = new AbortController();
      const cancelTimer = host.setTimeout(() => timeout.abort(), 12000);
      try {
        ws = await network.connect(socketUrl,timeout.signal);
        stage(phase++,0x32c778);
        const bytes = Uint8Array.of(0,255,42);
        await ws.send(bytes,timeout.signal);
        stage(phase++,0x32c778);
        const reply = await ws.receive(timeout.signal);
        if (reply.done || reply.bytes.length !== bytes.length || !reply.bytes.every((value,index) => value === bytes[index]))
          throw new Error('Invalid binary echo');
        stage(phase,0x32c778);
      } catch (error) {
        if (!host.signal.aborted) stage(phase,0xc74b4b);
        throw error;
      } finally { cancelTimer(); await ws?.close(); }
    });
    run(3, async () => {
      const cancel = new AbortController();
      const pending = network.request(httpsUrl ?? 'https://denied.invalid',{signal:cancel.signal});
      cancel.abort();
      try { await pending; }
      catch (error) { if (error.name === 'AbortError') return; throw error; }
      throw new Error('Unexpected canceled operation success');
    });
    return {
      width:320,height:192,pages:[],
      capture() { return engine.captureSharedFrame({width:320,height:192,clearColor:0x183048,clearAlpha:1,outputAlpha:'opaque'}); },
      async close() { try { scope.dispose(); } finally { await engine.dispose(); } }
    };
  };
}

export const openGame = createNetworkProbe();
