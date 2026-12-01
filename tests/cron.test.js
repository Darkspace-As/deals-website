import test from "node:test";
import assert from "node:assert/strict";
import {scheduledJobName} from "../src/index.js";
test("consolidated cron preserves all five UTC minute routes and legacy rollout",()=>{
 for(const [minute,name] of [[7,"radar"],[17,"notifications"],[27,"discovery"],[37,"quality"],[47,"intelligence"]]){
  assert.equal(scheduledJobName({cron:"7,17,27,37,47 * * * *",scheduledTime:Date.UTC(2026,11,1,2,minute)}),name);
  assert.equal(scheduledJobName({cron:minute+" * * * *"}),name);
 }
 assert.equal(scheduledJobName({cron:"7,17,27,37,47 * * * *",scheduledTime:Date.UTC(2026,11,1,2,57)}),null);
 assert.equal(scheduledJobName({cron:"7,17,27,37,47 * * * *"}),null);
 assert.equal(scheduledJobName({cron:"unknown",scheduledTime:Date.UTC(2026,11,1,2,7)}),null);
});
