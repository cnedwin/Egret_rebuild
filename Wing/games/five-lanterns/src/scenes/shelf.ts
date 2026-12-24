import type { DisplayObject, PlayGame, PlayText, PlayTextOptions, Sprite } from '@egret/2d';
import { glint, glowDisc, lightRadius } from './lights.ts';

/** How many things may wait. The engine keeps about a million pixels of hidden words drawn, far more than these take. */
const room=36;

/**
 * Things that come back. The hand is built anew on every move, and a chain, an amount or a flash is called again and
 * again, but most of them stood there a moment ago. What the shelf makes waits hidden once its layer goes through
 * `remove`, and the next one that is the same is handed out as it is. The engine keeps the words of a hidden text
 * drawn, so no word is drawn twice and no card stands without its name for a frame; and a round light is cut into its
 * triangles once.
 */
export class Shelf {
  private readonly out=new Map<Sprite,{key:string;words?:string}>();
  private readonly waiting:{key:string;words?:string;node:Sprite}[]=[];
  private readonly game:PlayGame;
  private readonly home:Sprite;
  constructor(game:PlayGame) {
    this.game=game;
    // Not in the UI layer, where every text is set on the pixels of the screen in every frame, a hidden one too.
    this.home=game.sprite();
    this.home.visible=false;
  }

  private take<T extends Sprite>(key:string, layer:Sprite, make:()=>T, words?:string):T {
    const at=this.waiting.findIndex(one=>one.key===key);
    const node=at<0 ? make() : this.waiting.splice(at,1)[0].node as T;
    if(at>=0) {
      layer.addChild(node);
      node.visible=true;
      node.rotation=0;
      node.scaleX=node.scaleY=node.alpha=1;
    }
    this.out.set(node,{key,words});
    return node;
  }

  /** Like `game.text`. */
  text(words:string, options:PlayTextOptions & {layer:Sprite}):PlayText {
    const {x=0,y=0,layer,...look}=options;
    const label=this.take(JSON.stringify([words,look]),layer,()=>this.game.text(words,options),words);
    label.x=x; label.y=y;
    return label;
  }

  /**
   * A round light that adds to what is under it, with a bright heart if it is `hot`. Scale it from `lightRadius`; wider
   * than high, it is one light for things in a row.
   */
  light(layer:Sprite, color:number, hot=false):Sprite {
    const light=this.take((hot ? 'hot' : 'light')+color,layer,()=>{
      const node=this.game.sprite(p=>hot ? glowDisc(p,0,0,lightRadius,color) : glint(p,0,0,lightRadius,color,1.1),layer);
      node.blendMode='add';
      node.touchEnabled=false;
      return node;
    });
    light.x=light.y=0;
    return light;
  }

  /** Removes a layer, and keeps what the shelf made for it. Words that say something else by now go with the layer. */
  remove(layer:Sprite) {
    for(const [node,{key,words}] of this.out) {
      let at:DisplayObject | undefined=node.isDisposed ? undefined : node;
      while(at && at!==layer) at=at.parent;
      if(at || node.isDisposed) this.out.delete(node);
      if(!at || words!==undefined && (node as PlayText).text!==words) continue;
      this.home.addChild(node);
      this.waiting.push({key,words,node});
      if(this.waiting.length>room) this.game.remove(this.waiting.shift()!.node);
    }
    this.game.remove(layer);
  }
}
