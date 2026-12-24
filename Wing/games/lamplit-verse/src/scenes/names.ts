import type { PlayGame, Sprite } from '@egret/2d';
import type { Box } from './stand.ts';

/**
 * The names of what can be tapped on a page, for whoever has the screen read out. A name sits on a sheet of its own
 * within the thing. While a window is open over the page the names are put away, and the pictures stay in sight, out
 * of focus.
 */
export class Names {
  private readonly tags=new Set<Sprite>();
  private quiet=false;
  constructor(private game:PlayGame) {}
  /** `tap` answers a finger on the thing and its name alike. The thing takes the touches for all that is in it. */
  give(node:Sprite, area:Box, name:string, tap:()=>void) {
    node.hitArea=area;
    node.touchChildren=false;
    this.game.onTap(node,tap);
    this.call(node,area,name,tap);
  }
  /** Only the name, for a thing that takes its touches another way. */
  call(node:Sprite, {x,y,width,height}:Box, name:string, tap:()=>void) {
    const tag=this.game.sprite(g=>g.beginFill(0,.001).drawRect(x,y,width,height).endFill(),node);
    tag.touchEnabled=false;
    tag.visible=!this.quiet;
    this.game.onTap(tag,tap,{name});
    this.tags.add(tag);
    return tag;
  }
  hush(quiet:boolean) {
    this.quiet=quiet;
    for(const tag of this.tags) if(tag.isDisposed) this.tags.delete(tag); else tag.visible=!quiet;
  }
}
