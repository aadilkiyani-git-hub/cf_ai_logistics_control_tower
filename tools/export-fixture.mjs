import {writeFileSync} from 'node:fs';import {seed,snapshot} from '../src/domain.mjs';
const asOf='2026-12-03';const state=seed(asOf);writeFileSync(new URL('../docs/sample-snapshot.json',import.meta.url),JSON.stringify({asOf,source:state,computed:snapshot(state,asOf)},null,2)+'\n');
