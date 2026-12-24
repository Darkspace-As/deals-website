import {test,expect} from '@playwright/test';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
const key='synthetic-only-administrator-token-0000';
const headers={Authorization:'Bearer '+key};
const pages=['radar','discovery','quality','personal','notifications','assistant','system'];
async function login(page,route){
 await page.goto('/'+route+'.html');
 await page.fill('#token',key);
 await page.click('#login button');
 await expect(page.locator('#panel')).toBeVisible();
 await expect(page.locator('#token')).toHaveValue('');
 await expect(page.locator('#status')).toHaveText('操作完成');
}
async function shot(page,browserName,name){
 if(!process.env.RADAR_SCREENSHOTS)return;
 const {width,height}=page.viewportSize();
 await page.screenshot({path:join(process.env.RADAR_SCREENSHOTS,browserName+'-'+name+'-'+width+'x'+height+'.png')});
}
async function fits(page){
 const excess=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
 expect(excess,page.url()).toBeLessThanOrEqual(1);
}
test('five jobs, mocked search and unauthorized boundaries',async({request})=>{
 for(const route of pages){
  const r=await request.get('/api/admin/'+route);
  expect(r.status()).toBe(401);expect(r.headers()['cache-control']).toBe('no-store');
 }
 for(const job of ['radar','discovery','quality','intelligence','notifications']){
  const r=await request.post('/api/admin/system/run',{headers,data:{job}});
  expect((await r.json()).outcome).toBe('ok');
 }
 const r=await request.post('/api/admin/system/search',{headers,data:{consent:true,query:'public offer'}});
 expect((await r.json()).results[0].title).toContain('本地');
});
for(const [width,height] of [[320,640],[390,844],[820,1180],[1366,900]]){
 test('workspace '+width,async({page,browserName})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height});await page.goto('/');
  await expect(page.locator('#record-grid article').first()).toBeVisible();
  await fits(page);
  if([390,1366].includes(width))await shot(page,browserName,'home');
  await page.fill('#search','synthetic-no-hit');await expect(page.locator('#empty')).toBeVisible();
  await page.fill('#search','');await page.click('#theme-toggle');
  if(width<=820){
   await page.click('#workspace-menu');await expect(page.locator('#workspace-nav')).toHaveAttribute('data-open','true');
   await page.keyboard.press('Escape');await expect(page.locator('#workspace-menu')).toHaveAttribute('aria-expanded','false');
  }
  for(const route of pages){
   await login(page,route);await fits(page);
   if((route==='system'&&width===390)||(route==='discovery'&&width===820))await shot(page,browserName,route);
   if(width===820){
    await page.setViewportSize({width:1180,height:820});await fits(page);
    await page.setViewportSize({width,height});
   }
   await page.click('#logout');await expect(page.locator('#panel')).toBeHidden();
   await expect(page.locator('#login')).toBeVisible();
  }
  expect(errors).toEqual([]);
 });
}
test('authentication failure, private note, navigation, export and revoked access',async({page,context,browserName})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/personal');await page.fill('#token','wrong');await page.click('#login button');
 await expect(page.locator('#status')).toContainText('授权失败');
 await login(page,'personal');
 const title='模拟笔记 '+browserName;
 await page.fill('#note [name=title]',title);await page.fill('#note textarea','<b>仅本地</b>'+'长文'.repeat(150));
 await page.locator('#note button').first().click();
 await expect(page.locator('#notes')).toContainText(title);
 await expect(page.locator('#notes b')).toHaveCount(0);await fits(page);
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#export')]);
 expect(readFileSync(await download.path(),'utf8')).toContain(title);
 if(await page.locator('#compare input').count()<2){
  for(let i=0;i<2;i++){
   await page.locator('#catalog article button').first().click();
   await expect(page.locator('#compare input')).toHaveCount(i+1);
  }
 }
 for(let i=0;i<2;i++)await page.locator('#compare input').nth(i).check();
 await expect(page.locator('#comparison tr')).toHaveCount(3);await fits(page);
 await page.click('#workspace-menu');await page.locator('#workspace-nav a[href="/quality.html"]').click();
 await expect(page.locator('#login')).toBeVisible();await page.goBack();
 await expect(page.locator('#panel')).toBeHidden();await expect(page.locator('#notes')).not.toContainText(title);
 await login(page,'personal');
 await context.setOffline(true);
 await page.click('#refresh');await expect(page.locator('#status')).toContainText('请求失败');
 await context.setOffline(false);
 await page.evaluate(()=>{
  const original=window.fetch;
  window.fetch=(url,init)=>original(url,{...init,headers:{...init.headers,Authorization:'Bearer expired'}});
 });
 await page.click('#refresh');await expect(page.locator('#panel')).toBeHidden();
 await expect(page.locator('#notes')).toBeEmpty();
});
test('filtered pages, public AI evidence and logical download',async({page})=>{
 await page.setViewportSize({width:375,height:667});
 await login(page,'discovery');
 await page.locator('#documents .list-footer').getByText('下一页').click();
 await expect(page.locator('#documents article')).toHaveCount(1);
 await page.fill('#filter','模拟公告');await page.click('#apply-filter');
 await expect(page.locator('#documents article')).toHaveCount(25);
 await login(page,'assistant');
 await page.locator('details summary').first().click();
 await page.locator('#source-list input').first().check();await page.fill('#question','请总结公开资料');
 await page.check('#consent');await page.click('#send');
 await expect(page.locator('#conversation')).toContainText('公开资源快照');
 await login(page,'system');page.on('dialog',d=>d.accept());
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#backup-private')]);
 const body=JSON.parse(readFileSync(await download.path(),'utf8'));
 expect(body.consistent_snapshot).toBe(false);expect(body.tables.private_notes).toBeDefined();expect(body.tables.records).toBeUndefined();
});
test('PWA upgrade, offline shell, recovery and cache isolation',async({page,context,browserName})=>{
 await page.setViewportSize({width:1280,height:720});await page.goto('/offline');
 await page.evaluate(()=>caches.open('overseas-radar-shell-v11').then(()=>true));
 await page.goto('/');
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:8000});
 const manifest=await page.evaluate(()=>fetch('/manifest.webmanifest').then(r=>r.json()));
 for(const icon of manifest.icons)expect((await page.request.get(icon.src)).ok()).toBeTruthy();
 await login(page,'personal');
 const cache=await page.evaluate(async()=>({keys:await caches.keys(),paths:(await (await caches.open('overseas-radar-shell-v12')).keys()).map(r=>new URL(r.url).pathname)}));
 expect(cache.keys).not.toContain('overseas-radar-shell-v11');
 expect(cache.paths.sort()).toEqual(['/offline','/radar-icon.svg','/reconnect.js','/workspace.css']);
 await context.setOffline(true);
 try{
  await page.goto('/system');
  await expect(page.locator('h1')).toContainText('当前没有网络连接');
  await shot(page,browserName,'offline');
 }finally{await context.setOffline(false);}
 await expect(page.locator('#login')).toBeVisible({timeout:8000});
});

test('home authentication and CRUD with archive, restoration and history',async({request,page,browserName})=>{
 await page.goto('/');
 await page.click('#admin-toggle');
 await page.fill('#token',key);await page.click('#admin-load');
 await expect(page.locator('#admin-data-status')).toHaveText('授权数据已加载');
 await page.click('#admin-logout');
 await expect(page.locator('#token')).toHaveValue('');
 await expect(page.locator('#admin-data-status')).toHaveText('已退出');
 const data={title:'本地合成条目',provider:'Example',category_id:'bank',summary:'Synthetic only',amount:'Unknown',details:'Verify',source_url:'https://example.test/'+browserName,tags:['sample'],verified_at:'2026-12-24'};
 const create=await request.post('/api/records',{headers,data});
 expect(create.status()).toBe(201);
 const {record:{id}}=await create.json();
 const path='/api/records/'+id;
 expect((await request.put(path,{headers,data:{...data,title:'Updated'}})).ok()).toBeTruthy();
 for(const archived of [true,false]){
  expect((await request.post('/api/admin/records/'+id+'/archive',{headers,data:{archived}})).ok()).toBeTruthy();
  expect((await request.get(path)).status()).toBe(archived?404:200);
 }
 const versions=await request.get('/api/admin/quality/history/'+id,{headers});
 expect((await versions.json()).pages.versions.total).toBe(4);
 const list=await request.get('/api/records');
 expect(list.headers()['cache-control']).toContain('public');
 expect((await request.get('/api/records',{headers})).headers()['cache-control']).toBe('no-store');
});

test('candidate review requires confirmation and preserves the original evidence',async({page,browserName})=>{
 await login(page,'quality');
 const candidate=page.locator('#candidates article').filter({hasText:'模拟公告'}).first();
 const url=await candidate.locator('a').getAttribute('href');
 await candidate.locator('button').click();
 const title='人工核验样例 '+browserName;
 for(const [field,value] of Object.entries({title,provider:'Example',summary:'Fixture',amount:'Unknown',details:'Sample'}))
  await page.fill('#promote [name='+field+']',value);
 await page.locator('#promote button').first().click();
 await expect(page.locator('#promote')).toBeVisible();
 await page.check('#promote [name=confirm]');
 await page.locator('#promote button').first().click();
 const record=page.locator('#records article').filter({hasText:title});
 await expect(record.locator('a').first()).toHaveAttribute('href',url);
 await record.getByText('查看历史').click();
 await expect(record.locator('h4').first()).toContainText('created');
});

test('phone paging preserves drafts and mocked delivery is claimed once',async({page,request,browserName})=>{
 await page.setViewportSize({width:375,height:667});
 const api='/api/admin/notifications';
 const read=async()=> (await request.get(api,{headers})).json();
 const channel=browserName==='webkit'?'email':'telegram';
 const settings={new_items:true,changes:true,expiry:true,health:true,daily:true,weekly:true,
  telegram:false,email:false,keyword:'',category:'',expiry_days:7};
 const save=async data=>expect((await request.put(api+'/settings',{headers,data})).ok()).toBeTruthy();
 await save({...settings,[channel]:true});
 try{
  const run=async()=> (await request.post(api+'/run',{headers})).json();
  const first=await run();
  expect(first.delivery).toEqual([{channel,status:'accepted'}]);
  const repeat=await run();
  expect(repeat.count).toBe(0);
  expect(repeat.delivery).toEqual([]);
  expect((await read()).deliveries.filter(r=>r.channel===channel)).toHaveLength(1);
 }finally{await save(settings);}
 await login(page,'notifications');
 const input=page.locator('#settings [name=keyword]');
 await input.fill('unsaved');
 await page.locator('#messages .list-footer').getByText('下一页').click();
 await expect(page.locator('#messages .list-pages')).toContainText('2 /');
 await expect(input).toHaveValue('unsaved');
 await fits(page);
 await page.click('#logout');
 await expect(input).toHaveValue('');
});
