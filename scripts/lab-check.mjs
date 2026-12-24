import {chromium,webkit,request} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {labConfig} from './lab.mjs';

const name=process.argv[2];
assert.match(name,/^radar-lab-[a-f0-9]{12}$/);
const folder=join('.wrangler',name);
const read=file=>JSON.parse(readFileSync(join(folder,file),'utf8'));
const config=read('wrangler.json'),host=config.vars.LAB_HOST;
const expected=labConfig(name,host,read('created.json'),Number(config.vars.LAB_UNTIL));
assert.equal(config.name,name);
assert.deepEqual(config.d1_databases,expected.d1_databases);
const baseURL='https://'+host,ignoreHTTPSErrors=host==='127.0.0.1:8793';
const keys=read('lab.keys.json');
const headers={Authorization:'Bearer '+keys.LAB_ADMIN};
const settings={baseURL,ignoreHTTPSErrors};
const api=await request.newContext(settings);
const login={form:{code:keys.LAB_ACCESS},headers:{Origin:baseURL},maxRedirects:0};
assert.equal((await api.get('/api/records')).status(),403);
assert.equal((await api.post('/__lab/access',{...login,form:{code:'wrong'}})).status(),403);
assert.equal((await api.post('/__lab/access',login)).status(),303);
assert.equal((await api.get('/api/admin/personal')).status(),401);
assert.equal((await api.post('/__lab/tick/7')).status(),403);
assert.equal((await api.post('/__lab/tick/7',{headers:{...headers,Origin:'https://wrong.invalid'}})).status(),403);
assert.equal((await api.get('/api/admin/personal',{headers:{Authorization:'Bearer synthetic-only-administrator-token-0000'}})).status(),401);
const info=async()=>{
 const r=await api.get('/api/admin/system',{headers});
 assert.equal(r.headers()['cache-control'],'no-store');
 assert.equal(r.status(),200);
 return {body:await r.json(),used:Number(r.headers()['x-lab-used'])};
};
const before=await info();
assert.equal(before.body.tables.public.includes('private_notes'),false);
assert.equal(before.body.tables.private.includes('records'),false);
console.log('Authentication, origin, isolated table lists, private no-store OK');
for(const [minute,job] of [[7,'radar'],[17,'notifications'],[27,'discovery'],[37,'quality'],[47,'intelligence']]){
 const res=await api.post('/__lab/tick/'+minute,{headers});
 assert.equal(res.status(),200);
 const run=await res.json();
 assert.equal(run.job,job);
 assert.equal(run.outcome,'ok');
 assert.equal(run.executions,(before.body.jobs.find(row=>row.job===job)?.executions||0)+1);
 console.log('scheduled replay',minute,job,run.outcome);
}
const after=await info();
assert.ok(after.body.history.slice(0,5).every(row=>row.outcome==='ok'));
assert.ok(after.body.counts.discovery>=26);
assert.equal(after.body.auto_ai,false);
for(const engine of [chromium,webkit]){
 const browser=await engine.launch(ignoreHTTPSErrors&&engine===chromium?{args:['--ignore-certificate-errors']}:{});
 try{
  const ctx=await browser.newContext({...settings,viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',e=>errors.push(e.name));
  const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.goto('/');
  await page.fill('input[name=code]',keys.LAB_ACCESS);
  await page.click('button');
  await page.locator('#record-grid article').first().waitFor();
  await fits();
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.click('#workspace-menu');
  await page.locator('#workspace-nav[data-open=true]').waitFor();
  await page.keyboard.press('Escape');
  const manifest=await (await ctx.request.get('/manifest.webmanifest')).json();
  for(const icon of manifest.icons)assert.ok((await ctx.request.get(icon.src)).ok());
  const enter=async route=>{
   await page.goto('/'+route);
   await page.fill('#token',keys.LAB_ADMIN);await page.click('#login button');
   await page.locator('#panel').waitFor();await fits();
  };
  await enter('personal');
  await page.locator('#notes').getByText('模拟笔记',{exact:true}).first().waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#export')]);
  assert.ok(readFileSync(await download.path(),'utf8').includes('模拟笔记'));
  await page.click('#logout');assert.ok(await page.locator('#panel').isHidden());
  await page.setViewportSize({width:820,height:1180});
  await enter('discovery');
  await page.locator('#documents .list-footer').getByText('下一页').click();
  await page.locator('#documents .list-pages').getByText(/2 \/ 2/).waitFor();
  await page.setViewportSize({width:1180,height:820});await fits();
  const paths=await page.evaluate(async()=> (await Promise.all((await caches.keys()).map(async key=>
    (await (await caches.open(key)).keys()).map(r=>new URL(r.url).pathname)))).flat());
  assert.deepEqual(paths.sort(),['/offline','/radar-icon.svg','/reconnect.js','/workspace.css']);
  await ctx.setOffline(true);
  try{await page.goto('/system');await page.locator('h1').filter({hasText:'当前没有网络连接'}).waitFor();}
  finally{await ctx.setOffline(false);}
  await page.locator('#login').waitFor();
  assert.deepEqual(errors,[]);
  console.log(engine.name(),browser.version(),'390x844, 820x1180, 1180x820, paging, private export and logout, PWA offline/reconnect OK');
 }finally{await browser.close();}
}
const end=await info();
assert.ok(end.used>after.used&&end.used<=1200);
console.log('Test API + replay slots used',end.used,'/ 1200');
await api.dispose();
