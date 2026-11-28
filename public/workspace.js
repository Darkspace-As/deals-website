/* Only appearance preference is persisted; no credentials or application content. */
(()=>{
 const root=document.documentElement, key='overseas-radar-theme', media=matchMedia('(prefers-color-scheme: dark)');
 let preference='system';
 try{const saved=localStorage.getItem(key);if(['light','dark','system'].includes(saved))preference=saved;}catch{}
 const button=document.getElementById('theme-toggle'), label=document.getElementById('theme-label');
 function apply(){const effective=preference==='system'?(media.matches?'dark':'light'):preference;root.dataset.theme=effective;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',effective==='dark'?'#212121':'#ffffff');if(label)label.textContent=({system:'跟随系统',light:'浅色',dark:'深色'})[preference];if(button)button.setAttribute('aria-label','外观：'+({system:'跟随系统',light:'浅色',dark:'深色'})[preference]+'，点击切换');}
 apply();button?.addEventListener('click',()=>{preference=({system:'light',light:'dark',dark:'system'})[preference];try{localStorage.setItem(key,preference);}catch{}apply();});media.addEventListener?.('change',apply);
 const menu=document.getElementById('workspace-menu'),nav=document.getElementById('workspace-nav');
 function setOpen(open){nav.dataset.open=String(open);menu.setAttribute('aria-expanded',String(open));}
 if(menu&&nav){menu.addEventListener('click',()=>setOpen(nav.dataset.open!=='true'));nav.addEventListener('click',e=>{if(e.target.closest('a'))setOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav.dataset.open==='true'){setOpen(false);menu.focus();}});matchMedia('(min-width:861px)').addEventListener?.('change',()=>setOpen(false));}
 document.getElementById('workspace-search')?.addEventListener('submit',e=>{e.preventDefault();document.getElementById('offers')?.scrollIntoView({block:'start'});});
 // Jump links are only exposed after the existing authenticated panel is shown.
 const panel=document.getElementById('panel'),jumps=document.getElementById('workspace-jumps');
 if(panel&&jumps){const sync=()=>{jumps.hidden=panel.hidden;document.querySelector('.workspace-auth')?.classList.toggle('is-connected',!panel.hidden);};sync();new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});}
})();

if(typeof navigator!== "undefined" && "serviceWorker" in navigator && location.protocol==="https:"){navigator.serviceWorker.register("/sw.js").catch(()=>{});}
