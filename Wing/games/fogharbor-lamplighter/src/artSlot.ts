import type { WingContext } from '@egret/wing/runtime';

// Wing also reads the slot families when it exports an editable template.
export function artSlot(wing:WingContext,id:string) {
  const split=id.indexOf('-'),item=id.slice(split+1);
  switch(id.slice(0,split)){
    case 'gear': return wing.asset('gear-'+item);
    case 'part': return wing.asset('part-'+item);
    case 'super': return wing.asset('super-'+item);
    case 'supply': return wing.asset('supply-'+item);
    case 'bench': return wing.asset('bench-'+item);
    case 'chart': return wing.asset('chart-'+item);
    case 'bank': return wing.asset('bank-'+item);
    case 'dock': return wing.asset('dock-'+item);
    case 'gem': return wing.asset('gem-'+item);
    case 'mark': return wing.asset('mark-'+item);
    default: return wing.asset(id);
  }
}
