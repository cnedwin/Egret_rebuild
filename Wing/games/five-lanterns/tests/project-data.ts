import tables from '../tables.json' with { type: 'json' };
import sliders from '../tuning.json' with { type: 'json' };
import { loadData } from '../src/data.ts';

export { tables, sliders };

export function loadProjectData() {
  loadData(undefined, tables, sliders.parameters);
}
loadProjectData();
