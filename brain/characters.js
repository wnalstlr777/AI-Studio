import {cleanName,collectProfile,publicName,record} from '../scripts/wow-profile.mjs';

export function characterStore(db, collect=collectProfile) {
  db.exec('CREATE TABLE IF NOT EXISTS wow_profiles(name TEXT PRIMARY KEY, data TEXT NOT NULL)');
  const all = db.prepare('SELECT data FROM wow_profiles ORDER BY rowid');
  const get = db.prepare('SELECT data FROM wow_profiles WHERE name=?');
  const save = db.prepare('INSERT OR REPLACE INTO wow_profiles VALUES(?,?)');
  const pending = new Set();
  const read = name => JSON.parse(get.get(name)?.data ?? 'null');
  const write = data => save.run(data.name,JSON.stringify(data));
  const list = () => all.all().map(r=>JSON.parse(r.data));
  let main = read(publicName)?.main ?? publicName;
  function settings() {
    const s = read(publicName) ?? {name:publicName};
    s.main = main;
    write(s);
  }
  async function update(name,link) {
    if (pending.has(name)) throw Error('busy');
    pending.add(name);
    const prior = read(name);
    try {
      const snapshot = await collect(name,link?.request,new Date(),link?.uid,undefined,prior?.days?.at(-1)?.equipment??[]);
      if (link && !link.active()) throw Error('disconnected');
      const current = read(name);
      const next = record(current,snapshot);
      if (current?.automatic || (link && !current?.days && name!==publicName)) next.automatic=true;
      if (current?.crafts) next.crafts = current.crafts;
      if (name===publicName) next.main = main;
      write(next);
    } catch {
      if (prior && (!link || link.active())) write({...read(name),failedAt:new Date().toISOString()});
      throw Error('profile unavailable');
    } finally { pending.delete(name); }
  }
  return {
    importCharacter(name,uid,request,active) {
      return update(name,{uid,request,active});
    },
    async tick() {
      for (const p of list()) {
        if (p.automatic || !p.days || pending.has(p.name)) continue;
        const age = Date.now()-Date.parse(p.failedAt ?? p.days.at(-1).at);
        if (age > (p.failedAt ? 3600000 : 6*3600000)) await update(p.name).catch(()=>{});
      }
    },
    async command({action,name:input,group,undo}) {
      const name = cleanName(input ?? publicName);
      const prior = read(name);
      if (action==='register') {
        if (prior?.days || list().length+pending.size>=21) throw Error('duplicate or full');
        await update(name);
      } else if (action==='refresh' && (prior || name===publicName)) await update(name);
      else if (action==='main' && (prior || name===publicName)) { main=name; settings(); }
      else if (action==='remove' && prior && name!==publicName && !pending.has(name)) {
        db.prepare('DELETE FROM wow_profiles WHERE name=?').run(name);
        if (name===main) { main=publicName; settings(); }
      } else if (action==='craft' && (prior || name===publicName) && /^[a-z0-9-]{1,50}$/.test(group)) {
        const p = prior ?? {name};
        p.crafts ??= {};
        if (undo) delete p.crafts[group];
        else p.crafts[group]=Date.now();
        write(p);
      } else if (action!=='list') throw Error('invalid action');
      return {main,profiles:list(),configured:collect!==collectProfile ||
        Boolean(process.env.WOW_BLIZZARD_CLIENT_ID && process.env.WOW_BLIZZARD_CLIENT_SECRET)};
    }
  };
}
