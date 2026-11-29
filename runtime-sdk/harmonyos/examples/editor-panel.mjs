// SPDX-License-Identifier: Apache-2.0
import { Sprite } from '@egret/engine';
import { openEngineProject } from '../../project/portable-engine-project.mjs';

// The HUD reports actual edit results; no ArkUI success is inferred from opening a keyboard.
const definition={width:192,height:128,clearColor:0x151f30,
  create({engine,scope,editText}){
    const panel=engine.stage.addChild(scope.use(new Sprite()));
    panel.graphics.beginFill(0x314461).drawRect(8,8,176,112).endFill();
    panel.graphics.beginFill(0x2157a8).drawRect(16,26,72,42).endFill();
    panel.graphics.beginFill(0x7754a8).drawRect(104,26,72,42).endFill();
    panel.graphics.beginFill(0xffffff).drawRect(28,45,48,4).drawRect(116,34,48,4).drawRect(116,45,48,4).drawRect(116,56,48,4).endFill();
    const status=engine.stage.addChild(scope.use(new Sprite()));
    const focus=engine.stage.addChild(scope.use(new Sprite()));
    const change=engine.stage.addChild(scope.use(new Sprite()));
    function paint(node,color,x,y,w,h){node.graphics.clear();node.graphics.beginFill(color).drawRect(x,y,w,h).endFill();}
    const statusColor=color=>paint(status,color,16,84,160,20);
    const focusColor=color=>paint(focus,color,16,16,16,4);
    const changeColor=color=>paint(change,color,40,16,16,4);
    statusColor(0x51627b);focusColor(0x51627b);changeColor(0x51627b);
    let pending=false,closed=false;
    async function open(multiline){
      if(pending||closed)return;
      pending=true;statusColor(0xe8ac38);focusColor(0x51627b);changeColor(0x51627b);
      try{
        const initial=multiline?'First\n第二行':'Egret7';
        const result=await editText({text:initial,multiline,maxLength:32,
          onFocus:()=>focusColor(0xfecf56),onChange:()=>changeColor(0xffffff)});
        if(closed)return;
        const expected=initial+'X';
        statusColor(result.status==='canceled'?0xb8424f:
          result.text===expected?0x25d070:result.text===initial?0x39cddd:0xa9e744);
      }catch{if(!closed)statusColor(0xe77838);}
      finally{pending=false;}
    }
    return {input(event){if(event.type==='down'&&event.y>=26&&event.y<=68){
      if(event.x>=16&&event.x<=88)void open(false);
      else if(event.x>=104&&event.x<=176)void open(true);
    }},close(){closed=true;}};
  }
};
export async function openGame(host){return openEngineProject(definition,host);}
