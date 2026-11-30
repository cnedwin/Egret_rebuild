// SPDX-License-Identifier: Apache-2.0
// Original shared market/inspector scenario; no assets or gameplay borrowed from the reference games.
import {defineSharedGame,openSharedGame} from '@egret/native-game';
const width=720,height=480;
const rect=(type,name,x,y,w,h,extra={})=>({type,name,x,y,width:w,height:h,...extra});
const text=(name,x,y,w,h,words,extra={})=>rect('text',name,x,y,w,h,{text:words,color:0xeeeecc,size:22,...extra});
const button=(name,x,y,w,h,words,extra={})=>rect('button',name,x,y,w,h,{text:words,...extra});
const paragraph={fontFamilies:['sans-serif'],lineHeight:28,locale:'zh-CN',maxLines:3,density:2};
const definition=defineSharedGame({width,height,clearColor:0x101d28,requires:['ui','ui.text','ui.views','assets','input.touch'],async create(services) {
  const ui=services.views;
  let view,modal,phase='dense',last='',price=5,buys=0,tab='offers',frame=0,scrollSaved=0;
  const state={};
  const observe=()=>{
    const labels=ui.diagnostics();
    const snapshot=ui.semantics.snapshot;
    const value={phase,price,buys,tab,labels:labels.labels.labels,textPages:labels.labels.pages,paragraphPages:labels.paragraphPages,imagePages:labels.imagePages,
      semanticCount:snapshot.nodes.length,focus:modal?.focused??view?.focused,offset:phase==='market'?view.scroll('offerShelf').offset:0,
      scrollSaved,next:phase==='market'?view.visibleRect('next'):undefined,marketButton:phase==='dense'?view.visibleRect('market'):undefined,
      first:phase==='market'?view.visibleRect('buy0'):undefined,last:phase==='market'?view.visibleRect('buy23'):undefined};
    const encoded=JSON.stringify(value);if(encoded!==last){last=encoded;services.state(value);}
  };
  const change=fn=>()=>{fn();};
  function dense(){
    view?.close();phase='dense';
    const labels=Array.from({length:48},(_,i)=>text('label'+i,16+(i%6)*114,12+Math.floor(i/6)*42,112,38,'工坊 '+i,{size:19}));
    view=ui.show({label:'Native dense label fixture',root:{type:'panel',name:'dense',card:true,width,height,children:[
      ...labels,text('notice',16,360,280,84,'营建清单：Build the workshop and station.',{paragraph}),
      rect('image','icon',316,370,64,64,{src:'assets/icon.png',label:'Tile'}),
      button('market',480,390,210,60,'进入集市 Market')
    ]}},{bind:{market:{tap:change(market)}}});
  }
  function rows(){
    const out=[];
    for(let i=0;i<24;i++){
      const x=(i%2)*332,y=Math.floor(i/2)*92;
      out.push(rect('panel','offer'+i,x,y,324,84,{card:true,color:0x29483c,children:[
        text('offerName'+i,6,2,298,30,'兵器 '+i+' Workshop',{size:18,color:0xffda74}),
        button('buy'+i,6,38,150,42,'购入 '+price,{size:17}),
        button('lock'+i,164,38,150,42,'锁定 '+i,{size:17})
      ]}));
    }
    return out;
  }
  function market(){
    view?.close();phase='market';
    const bind={offersTab:{selected:()=>tab==='offers',tap:()=>{tab='offers';}},gearTab:{selected:()=>tab==='gear',tap:()=>{tab='gear';}},
      next:{tap:()=>{scrollSaved=view.scroll('offerShelf').offset;inspector();}},reroll:{tap:()=>{price+=1;view.refresh();}}};
    for(let i=0;i<24;i++){
      bind['buy'+i]={text:()=> '购入 '+price,tap:()=>{buys++;price++;},label:()=> '购入兵器 '+i+' '+price};
      bind['lock'+i]={tap:()=>{},text:()=>tab==='gear'?'已锁 '+i:'锁定 '+i};
    }
    view=ui.show({label:'Native market fixture',root:{type:'panel',name:'marketPane',card:true,width,height,children:[
      rect('panel','marketTabs',16,8,688,48,{role:'tablist',label:'Market tabs',children:[
        button('offersTab',0,0,230,44,'货架 Offers',{role:'tab',selected:true}),
        button('gearTab',240,0,230,44,'装备 Gear',{role:'tab',selected:false}),
        button('reroll',480,0,200,44,'刷新 Price')
      ]}),
      rect('panel','offerShelf',16,64,688,332,{scroll:'vertical',children:rows()}),
      text('feedback',16,414,380,48,'选择兵器后继续下一波',{size:21}),
      button('next',480,410,224,58,'下一波 Next')
    ]}},{state,bind,gamepad:true});
    view.focus('buy0');
  }
  function inspector(){
    phase='inspector';
    modal=ui.show({label:'Inspector',modal:true,root:{type:'panel',name:'sheet',anchor:'center',card:true,color:0x253744,width:560,height:390,
      children:[text('sheetHeading',20,8,500,42,'桃溪经营详情 Inspector',{size:24,bold:true}),
        rect('panel','sheet-content',20,60,516,260,{scroll:'vertical',layout:'column',gap:8,
          children:Array.from({length:12},(_,i)=>({type:'text',name:'sheetRow'+i,text:'工人 '+i+' Building requirements and detailed terms.',width:488,height:60,size:17,paragraph}))}),
        button('close',360,332,170,48,'关闭 Close')] }},
      {initialFocus:'close',dismiss:()=>close(),bind:{close:{tap:()=>close()}}});
  }
  function close(){modal?.close();modal=undefined;phase='market';view.refresh();}
  dense();
  return {
    update(){if(++frame%15===1)observe();},
    close(){modal?.close();view?.close();}
  };
}});
export const openGame=(host,options)=>openSharedGame(definition,host,options);
