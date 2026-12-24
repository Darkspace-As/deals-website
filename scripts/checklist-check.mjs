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
   if(url.origin!==baseURL||!['/checklist','/checklist.css','/checklist.js','/checklist-model.js','/checklist-export.js','/__lab/access','/favicon.ico'].includes(url.pathname))
    unexpected.push(url.pathname);
  });
  const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  for(const part of ['','.js','-model.js','-export.js','.css']){
   const r=await ctx.request.get('/checklist'+part,{maxRedirects:0});
   assert.equal(r.status(),403);assert.equal(r.headers()['cache-control'],'no-store');
  }
  await page.goto('/checklist');
  await page.fill('[name=code]',keys.LAB_ACCESS);
  await page.click('button');
  await page.waitForURL(baseURL+'/checklist');
  await page.locator('#steps select').first().waitFor();
  const home=await ctx.request.get('/');
  assert.match(await home.text(),/href="\/checklist">实机验收与反馈/);
  for(const part of ['','.js','-model.js','-export.js','.css']){
   const r=await ctx.request.get('/checklist'+part);
   assert.equal(r.status(),200);
   assert.equal(r.headers()['cache-control'],'no-store');
  }
  const boxes=page.locator('#steps select');
  assert.equal(await boxes.count(),16);
  for(const [width,height] of [[320,640],[390,844],[820,1180],[1180,820]]){
   await page.setViewportSize({width,height});await fits();
   if(process.env.RADAR_SCREENSHOTS&&[390,820].includes(width))
    await page.screenshot({path:join(process.env.RADAR_SCREENSHOTS,'checklist-'+engine.name()+'-'+width+'.png')});
  }
  await page.setViewportSize({width:390,height:844});
  await boxes.nth(0).selectOption('pass');await boxes.nth(3).selectOption('fail');
  assert.equal(await page.inputValue('[name="验收设备"]'),'iPad');
  assert.equal(await page.inputValue('[name="关联项目"]'),'布局与分屏');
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
  assert.equal(await page.locator('#progress').innerText(),'已核对 2 / 16');
  await fits();
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#save')]);
  const txt=readFileSync(await download.path(),'utf8');
  for(const text of ['iPhone · 完成 1 / 8 · 通过 1','iPad · 完成 1 / 8 · 通过 0 · 失败 1','模拟问题 1','模拟问题 2',
    '虚构设备','测试中文','Safari','步骤一\n步骤二','[待验证]'])assert.ok(txt.includes(text),text);
  assert.ok(!txt.includes(keys.LAB_ACCESS)&&!txt.includes(keys.LAB_ADMIN));
  for(const format of ['HTML','JSON']){
   await page.selectOption('#format',format);
   const [other]=await Promise.all([page.waitForEvent('download'),page.click('#save')]);
   const body=readFileSync(await other.path(),'utf8');
   assert.ok(!body.includes(keys.LAB_ACCESS)&&!body.includes(keys.LAB_ADMIN));
   if(format==='JSON'){
    const out=JSON.parse(body);
    assert.equal(out.summary[1].fail,1);assert.equal(out.issues[0]['关联项目'],'布局与分屏');
   }else assert.ok(body.includes('&lt;em&gt;纯文本')&&!body.includes('<em>纯文本'));
  }
  page.once('dialog',d=>d.accept());await page.locator('.remove').last().click();
  assert.equal(await page.locator('#reports details').count(),1);
  await page.click('#undo');
  assert.equal(await page.locator('#reports details').count(),2);
  await page.click('#preview summary');
  await page.waitForFunction(()=>document.getElementById('result').value.includes('测试中文'));
  page.once('dialog',d=>d.accept());await page.click('#clear');
  await page.reload();await page.locator('#reports input').first().waitFor();
  assert.equal(await page.locator('#steps select:not([data-value=todo])').count(),0);
  assert.equal(await page.inputValue('[name="问题标题"]'),'');
  await ctx.clearCookies();
  await page.reload();await page.locator('input[name=code]').waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(engine.name(),browser.version(),'protected checklist, four widths, two reports, reload, TXT/HTML/JSON, undo, preview, clear and re-lock passed');
 }finally{await browser.close();}
}
