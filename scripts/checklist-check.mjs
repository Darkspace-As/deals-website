// Browser-only lab validation. No job replays, API calls, or database writes.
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
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  const ctx=await browser.newContext({baseURL,ignoreHTTPSErrors:host==='127.0.0.1:8793',
   viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  const page=await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors=[],unexpected=[];
  page.on('pageerror',e=>errors.push(e.name));
  page.on('request',r=>{
   const url=new URL(r.url());
   if(url.protocol==='blob:')return;
   if(url.origin!==baseURL||!['/checklist','/checklist.css','/checklist.js','/checklist-model.js','/__lab/access','/favicon.ico'].includes(url.pathname))
    unexpected.push(url.pathname);
  });
  const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  for(const part of ['','.js','-model.js','.css']){
   const r=await ctx.request.get('/checklist'+part,{maxRedirects:0});
   assert.equal(r.status(),403);assert.equal(r.headers()['cache-control'],'no-store');
  }
  await page.goto('/checklist');
  await page.fill('[name=code]',keys.LAB_ACCESS);
  await page.click('button');
  await page.waitForURL(baseURL+'/checklist');
  await page.locator('#steps input').first().waitFor();
  const home=await ctx.request.get('/');
  assert.match(await home.text(),/href="\/checklist">实机验收与反馈/);
  for(const part of ['','.js','-model.js','.css']){
   const r=await ctx.request.get('/checklist'+part);
   assert.equal(r.status(),200);
   assert.equal(r.headers()['cache-control'],'no-store');
  }
  const boxes=page.locator('#steps input');
  assert.equal(await boxes.count(),12);
  for(const [width,height] of [[320,640],[390,844],[820,1180],[1180,820]]){
   await page.setViewportSize({width,height});await fits();
   if(process.env.RADAR_SCREENSHOTS&&[390,820].includes(width))
    await page.screenshot({path:join(process.env.RADAR_SCREENSHOTS,'checklist-'+engine.name()+'-'+width+'.png')});
  }
  await page.setViewportSize({width:390,height:844});
  await boxes.nth(0).check();await boxes.nth(3).check();
  await page.fill('[name="问题标题"]','模拟问题 1 <em>纯文本</em>');
  await page.fill('[name="设备型号"]','虚构设备');
  await page.selectOption('[name="打开方式"]','Safari');
  await page.fill('[name="复现步骤"]','步骤一\n步骤二');
  await page.click('#add');
  await page.locator('[name="问题标题"]').last().fill('模拟问题 2');
  await page.locator('[name="实际结果"]').last().fill('测试中文');
  await page.reload();
  await page.locator('#reports details').nth(1).waitFor();
  assert.equal(await page.locator('#reports em').count(),0);
  assert.equal(await page.locator('#progress').innerText(),'已通过 2 / 12');
  await fits();
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#save')]);
  const txt=readFileSync(await download.path(),'utf8');
  for(const text of ['iPhone · 已通过 1 / 6','iPad · 已通过 1 / 6','模拟问题 1','模拟问题 2',
    '虚构设备','测试中文','Safari','步骤一\n步骤二','[未勾选]'])assert.ok(txt.includes(text),text);
  assert.ok(!txt.includes(keys.LAB_ACCESS)&&!txt.includes(keys.LAB_ADMIN));
  await page.click('#preview summary');
  await page.waitForFunction(()=>document.getElementById('result').value.includes('测试中文'));
  page.once('dialog',d=>d.accept());await page.click('#clear');
  await page.reload();await page.locator('#reports input').first().waitFor();
  assert.equal(await page.locator('#steps input:checked').count(),0);
  assert.equal(await page.inputValue('[name="问题标题"]'),'');
  await ctx.clearCookies();
  await page.reload();await page.locator('input[name=code]').waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(engine.name(),browser.version(),'protected checklist, four widths, two reports, reload, TXT, preview, clear and re-lock passed');
 }finally{await browser.close();}
}
