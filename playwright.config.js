import {defineConfig} from '@playwright/test';
import {randomUUID} from 'node:crypto';
const baseURL='http://127.0.0.1:8792';
const flags=' --local -c wrangler.sandbox.toml --persist-to .wrangler/browser-'+randomUUID();
export default defineConfig({
 testDir:'./tests',testMatch:'browser.spec.js',workers:1,timeout:60000,
 use:{baseURL,actionTimeout:6000,navigationTimeout:10000},
 projects:['chromium','webkit'].map(browserName=>({name:browserName,use:{browserName}})),
 webServer:{
  command:['DB','PRIVATE_DB'].map(db=>'wrangler d1 migrations apply '+db+' -y'+flags)
   .concat('wrangler dev --ip 127.0.0.1 --port 8792 --var DISCOVERY_PAGE_SIZE:30'+flags).join(' && '),
  url:baseURL,timeout:180000,reuseExistingServer:false,env:{WRANGLER_SEND_METRICS:'false'}
 }
});
