/** The canvas keyboard listener also sees keys from Wing's semantic buttons.
 * Keep a focused activation with its original button across a scene change. */
export function routeButtonKeys() {
  const owners=new Map<string,HTMLElement>();
  const route=(event:KeyboardEvent)=>{
    if(event.key!=='Enter' && event.key!==' ')return;
    if(event.altKey||event.metaKey||event.ctrlKey)return;
    const down=event.type==='keydown';
    const focus=document.activeElement?.closest<HTMLElement>('button,[role="button"]');
    const owner=owners.get(event.key)??(down?focus:null);
    if(!owner)return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if(down)owners.set(event.key,owner);
    else owners.delete(event.key);
    if(owner===focus && !event.repeat && down===(event.key==='Enter')
        && !owner.matches(':disabled,[aria-disabled="true"]'))owner.click();
  };
  const blur=()=>owners.clear();
  window.addEventListener('keydown',route,true);
  window.addEventListener('keyup',route,true);
  window.addEventListener('blur',blur);
  return {dispose(){
    window.removeEventListener('keydown',route,true);
    window.removeEventListener('keyup',route,true);
    window.removeEventListener('blur',blur);
    owners.clear();
  }};
}
