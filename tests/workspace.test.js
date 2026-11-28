import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const original={"system.html":["login","token","status","panel","jobs","content","reports","web-form","backup-public","backup-private"],"assistant.html":["login","token","status","panel","ask","mode","question","send","conversation"],"notifications.html":["login","token","status","panel","run","refresh","settings","messages","runs","deliveries"],"index.html":["api-status","theme-toggle","hero-title","global-error","stat-records","stat-categories","stat-sources","offers","offers-title","search","filters","result-count","record-grid","empty","safety-title","admin-title","admin-toggle","admin-panel","token","admin-load","admin-data-status","record-form-title","record-form","record-id","record-reset","catalog-title","category-form","category-id","category-form-title","tag-form","tag-id","tag-form-title","category-admin-list","tag-admin-list","source-title","source-form","source-id","source-form-title","source-reset","source-admin-list","record-list-title","record-admin-list","admin-message","record-dialog","dialog-close","dialog-content"],"radar.html":["login","token","status","panel","run","refresh","sources","items","runs"],"discovery.html":["login","token","status","panel","add","term","category","run","refresh","keywords","filter","documents","runs"],"quality.html":["login","token","status","panel","run","refresh","records","candidates","promote","cancel","health"],"personal.html":["login","token","status","panel","refresh","export","logout","search","term","save-search","catalog","folder","folders","filter","bookmarks","compare","comparison","note","new-note","notes","clear","searches"]};
test('all eight pages preserve existing controls and have a shared navigation and theme',()=>{
 const routes=['/system.html','/assistant.html','/notifications.html','/','/radar.html','/discovery.html','/quality.html','/personal.html'];
 Object.keys(original).forEach((name,i)=>{
  const html=read(name),ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size,name+' duplicate ids');
  for(const id of original[name])assert.ok(ids.includes(id),name+' missing '+id);
  assert.match(html,/href="\/workspace\.css"/);assert.match(html,/src="\/workspace\.js"/);
  assert.ok(html.includes('href="'+routes[i]+'" aria-current="page"'));
  for(const route of routes)assert.ok(html.includes('href="'+route+'"'));
  if(name!=='index.html')for(const match of html.matchAll(/href="#(section-\d+)"/g))assert.ok(ids.includes(match[1]),name+' invalid section link');
 });
});
test('all application scripts parse and only shared theme script manages appearance',()=>{
 for(const name of ['app.js','workspace.js','radar-ui.js','discovery-ui.js','quality-ui.js','personal-ui.js','notifications-ui.js','assistant-ui.js','system-ui.js','sw.js'])new vm.Script(read(name),{filename:name});
 assert.ok(!read('app.js').includes("$('#theme-toggle').addEventListener"));
});
test('theme cycles system/light/dark, persists only appearance and mobile menu toggles',()=>{
 function element(){return {dataset:{},events:{},attrs:{},addEventListener(k,fn){this.events[k]=fn;},setAttribute(k,v){this.attrs[k]=v;},focus(){}};}
 const root=element(),button=element(),label=element(),menu=element(),nav=element(),media={matches:true,addEventListener(){}},stored={};
 const doc={documentElement:root,getElementById(id){return {'theme-toggle':button,'theme-label':label,'workspace-menu':menu,'workspace-nav':nav}[id]||null;},querySelector(){return null;},addEventListener(){}};
 vm.runInNewContext(read('workspace.js'),{document:doc,matchMedia:()=>media,localStorage:{getItem:k=>stored[k],setItem:(k,v)=>stored[k]=v}});
 assert.equal(root.dataset.theme,'dark');button.events.click();assert.equal(root.dataset.theme,'light');button.events.click();assert.equal(root.dataset.theme,'dark');button.events.click();assert.equal(label.textContent,'跟随系统');
 assert.deepEqual(Object.keys(stored),['overseas-radar-theme']);menu.events.click();assert.equal(menu.attrs['aria-expanded'],'true');menu.events.click();assert.equal(menu.attrs['aria-expanded'],'false');
});
