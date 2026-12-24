// Two independent browsers. Never write test feedback into the owner's cloud checklist.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium,webkit} from '@playwright/test';
import {labConfig} from './lab.mjs';

const name=process.argv[2];
assert.match(name,/^radar-lab-[a-f0-9]{12}$/);
const folder=join('.wrangler',name);
const read=file=>JSON.parse(readFileSync(join(folder,file),'utf8'));
const config=read('wrangler.json'),host=config.vars.LAB_HOST;
const expected=labConfig(name,host,read('created.json'),config.vars.LAB_UNTIL);
assert.equal(config.name,name);
assert.deepEqual(config.d1_databases,expected.d1_databases);
const baseURL='https://'+host;
const keys=read('lab.keys.json');

const local=host==='127.0.0.1:8793';
const browsers=[],errors=[];
async function device(engine,width){
 const browser=await engine.launch();browsers.push(browser);
 const ctx=await browser.newContext({baseURL,ignoreHTTPSErrors:local,viewport:{width,height:844},
  userAgent:width===390?'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1':
   'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1',hasTouch:true,isMobile:true});
 const page=await ctx.newPage();
 page.setDefaultTimeout(15000);
 page.on('pageerror',err=>errors.push(err.name));
 if(!local)await page.route('**/__lab/checklist',route=>route.request().method()==='GET'?route.continue():route.abort());
 const unauth=await ctx.request.get('/__lab/checklist');
 assert.equal(unauth.status(),403);
 await page.goto('/checklist');
 await page.fill('[name=code]',keys.LAB_ACCESS);
 await page.click('button');
 await page.waitForSelector('#steps select');
 assert.equal(await page.inputValue('#device'),width===390?'iPhone':'iPad');
 const denied=await ctx.request.get('/__lab/checklist');
 assert.equal(denied.status(),401);
 assert.equal(denied.headers()['cache-control'],'no-store');
 const connect=async(token=keys.LAB_ADMIN)=>{
  await page.fill('#token',token);
  await page.click('#connect button');
 };
 await connect('wrong');
 await page.waitForFunction(()=>document.getElementById('storage').textContent.includes('令牌错误'));
 const synced=()=>page.waitForFunction(()=>document.getElementById('state').textContent.startsWith('已同步'));
 const boxes=page.locator('#steps select'),title=page.locator('[name="问题标题"]');
 return {page,ctx,connect,synced,boxes,title};
}
async function run(){
 const a=await device(webkit,390),b=await device(chromium,820);
 if(local){
  const start=await a.ctx.request.get('/__lab/checklist',{headers:{authorization:'Bearer '+keys.LAB_ADMIN,'x-checklist-version':'2'}});
  assert.equal((await start.json()).revision,0,'Use a fresh, disposable local lab for write tests');
  // Exercise the previous version's tab-only draft.
  await a.page.evaluate(()=>sessionStorage.setItem('radar-lab-checklist-v1',JSON.stringify({checks:[true,...Array(11).fill(false)],reports:[{问题标题:'模拟手机'}]})));
  await a.page.reload();await a.page.waitForSelector('#steps select');
 }
 await Promise.all([a.connect(),b.connect()]);
 await Promise.all([a.synced(),b.synced()]);
 for(const {page} of [a,b]){
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.ok(!JSON.stringify(await page.evaluate(()=>[...Object.values(sessionStorage),...Object.values(localStorage)])).includes(keys.LAB_ADMIN));
 }
 if(!local){
  for(const {page} of [a,b]){
   assert.match(await page.innerText('#budget'),/1200/);
   assert.equal(await page.locator('#stamps strong').count(),2);
   await page.click('#refresh');
   await page.waitForFunction(()=>document.getElementById('state').textContent.startsWith('已同步'));
   await page.click('#lock');await page.waitForSelector('#connect button');
   assert.equal(await page.locator('#steps select:not([data-value=todo])').count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log('Cloud read only: two authenticated sessions, no-store, refresh, lock and responsive layout passed');
  return;
 }
 await a.boxes.nth(2).selectOption('pass');await b.boxes.nth(1).selectOption('pass');
 if(await b.title.count()>0&&await b.title.first().inputValue())await b.page.click('#add');
 await b.title.last().fill('模拟平板');
 await Promise.all([a.synced(),b.synced()]);
 await a.page.click('#refresh');await a.synced();
 assert.equal(await a.page.locator('#steps select:not([data-value=todo])').count(),3);
 assert.equal(await a.title.count(),2);
 await a.ctx.setOffline(true);
 await a.boxes.nth(4).selectOption('pass');
 await a.page.waitForFunction(()=>document.getElementById('state').textContent.includes('未同步'));
 await b.boxes.nth(5).selectOption('pass');await b.synced();
 await a.ctx.setOffline(false);await a.synced();
 const [file]=await Promise.all([b.page.waitForEvent('download'),b.page.click('#save')]);
 const txt=readFileSync(await file.path(),'utf8');
 for(const k of ['合并结果','模拟手机','模拟平板','iPhone · 完成 3 / 8','iPad · 完成 2 / 8'])assert.ok(txt.includes(k),k);
 assert.ok(!txt.includes(keys.LAB_ADMIN));
 await a.ctx.setOffline(true);await a.boxes.nth(8).selectOption('pass');
 await a.page.waitForFunction(()=>document.getElementById('state').textContent.includes('未同步'));
 await a.page.route('**/__lab/checklist',r=>r.abort());
 await a.ctx.setOffline(false);await a.page.reload();
 await a.page.unroute('**/__lab/checklist');
 await a.page.waitForFunction(()=>document.getElementById('storage').textContent.includes('待同步'));
 assert.equal(await a.page.locator('#steps select:not([data-value=todo])').count(),0);
 await a.connect();await a.synced();
 assert.equal(await a.page.locator('#steps select:not([data-value=todo])').count(),6);
 // A stale confirmation must not sign off on a different version.
 b.page.once('dialog',d=>d.accept());await b.page.click('#ack');
 await b.page.waitForFunction(()=>document.getElementById('warning').textContent.includes('未执行'));
 for(const client of [a,b]){
  await client.page.click('#refresh');await client.synced();
  client.page.once('dialog',d=>d.accept());await client.page.click('#ack');
  await client.page.waitForFunction(()=>document.getElementById('ack').disabled);
 }
 assert.match(await b.page.innerText('#state'),/双端已确认/);
 await b.page.click('#tools summary');
 await b.page.locator('#usage input').first().fill('96000');
 assert.match(await b.page.innerText('#limits'),/即将耗尽/);
 await b.boxes.nth(7).selectOption('na');await b.synced();
 assert.match(await b.page.innerText('#state'),/待确认/);
 await b.page.selectOption('#history',{index:1});
 b.page.once('dialog',d=>d.accept());await b.page.click('#restore');
 await b.synced();assert.equal(await b.boxes.nth(7).inputValue(),'todo');
 let attempts=0;
 await b.page.route('**/__lab/checklist',r=>++attempts===1?r.abort():r.continue());
 await b.boxes.nth(7).selectOption('pass');await b.synced();
 assert.equal(attempts,2);
 await b.ctx.clearCookies();await b.page.click('#refresh');
 await b.page.waitForFunction(()=>document.getElementById('storage').textContent.includes('失效'));
 assert.equal(await b.page.locator('#steps select:not([data-value=todo])').count(),0);
 assert.deepEqual(errors,[]);
 console.log('Two engines: legacy import, concurrent autosave, offline merge, reload, unified TXT, confirmations, history, quota warnings, retry and expired session passed');
}
try{await run();}finally{await Promise.all(browsers.map(b=>b.close()));}
