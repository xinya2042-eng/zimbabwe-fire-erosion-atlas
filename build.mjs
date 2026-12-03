import {stripTypeScriptTypes} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
const files = ['app.ts', 'panels.ts', 'boot.ts'];
const source = files.map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');
const bundle = stripTypeScriptTypes(source);
new Script(bundle);
writeFileSync(new URL('app.js', import.meta.url), bundle);
