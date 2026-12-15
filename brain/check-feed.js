// Validate public Pages data in an isolated, offline database. No credentials or paid calls.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from './facts.js';
import { Brain } from './engine.js';
const brain=new Brain({file:':memory:',load:c=>JSON.parse(readFileSync(join(process.argv[2],paths[c]),'utf8'))});
await brain.tick();
for (const c of Object.keys(paths)) {
  const snapshot=brain.one('SELECT data FROM snapshots WHERE category=?',c);
  if (snapshot) {
    const facts=JSON.parse(snapshot.data);
    console.log('::notice title=HINA AI BRAIN::'+c+' input verified · '+facts.rows.length+' rows · '+facts.at);
  } else console.warn('::warning::HINA AI BRAIN '+c+' input unavailable or stale');
}
brain.db.close();
