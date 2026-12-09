/** Keep the previous page while textures load. Only the last requested page
 * may replace it, and a closed screen may never publish pending work. */
export function galleryPage(active:()=>boolean) {
  let revision=0;
  return {
    show(ready:boolean,load:()=>Promise<unknown>,display:(loaded:boolean)=>void) {
      const id=++revision;
      if(ready) {if(active()) display(false);return;}
      void load().then(()=>{if(id===revision && active()) display(true);});
    },
    cancel(){revision++;}
  };
}
