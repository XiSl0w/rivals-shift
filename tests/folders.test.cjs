const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { ProfileStore } = require('../dist-electron/store.js');

const one = '76561198000000001';
const two = '76561198000000002';

test('Custom sort honors manual order even for current sessions and filtered subsets', async () => {
  const {sortAccounts} = await import('../src/account-order.ts');
  const accounts = [{steamId64:one,currentSession:true},{steamId64:two},{steamId64:'new'}];
  const sorted = sortAccounts(accounts, {}, 'custom', [two,'hidden',one]);
  assert.deepEqual(sorted.map(a=>a.steamId64), [two,one,'new']);
  assert.equal(accounts[0].steamId64,one);
});

test('legacy groups remain usable and folder renames, deletion and order survive reopens', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rival-folders-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store = new ProfileStore(dir);
  for(const id of [one,two]) await store.save({steamId64:id,group:'Ranked',note:'keep'});
  assert.deepEqual(await store.libraryLayout(),{folders:[],order:[]});
  const folders = [{name:'Scrims',color:'#ff8800',icon:'trophy'},{name:'Empty',color:'#22ccdd',icon:'star'}];
  const order = [two,one];
  await store.setLibraryLayout({folders,order},{from:'Ranked',to:'Scrims'});
  const next = new ProfileStore(dir);
  assert.deepEqual(await next.libraryLayout(),{folders,order});
  assert.equal((await next.get(one)).group,'Scrims');
  assert.equal((await next.get(two)).group,'Scrims');
  await assert.rejects(next.setLibraryLayout({folders,order:[one,one]}));
  await assert.rejects(next.setLibraryLayout({folders,order},{from:'Scrims',to:'missing'}));
  assert.equal((await next.get(one)).group,'Scrims');
  await next.setLibraryLayout({folders:folders.slice(1),order},{from:'Scrims',to:''});
  assert.equal((await next.get(one)).group,undefined);
  assert.equal((await next.get(one)).note,'keep');
  assert.deepEqual(await new ProfileStore(dir).libraryLayout(),{folders:folders.slice(1),order});
});
