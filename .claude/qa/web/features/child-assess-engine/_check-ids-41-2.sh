#!/usr/bin/env bash
# every id of bd-q8wt5e.41.2 has driver code in child-assess-engine/ (no "no driver code yet")
cd "$(dirname "$0")/../../../../.." && node -e '
const ids="CT107 CT173 CT121 CT140 CT141 CT142 CT150 CT151 CT171 CT172 CT174 CT180 CT184 CT302 CT181 CT204 CT205 CT206 CT199 CT200 CT288 CT297 CT293".split(" ");
const f=require("./.claude/qa/web/features/child-assess-engine.cjs");
const miss=ids.filter(id=>{const s=f.scenarios.find(x=>x.id===id);return !s||/notYet|no driver code yet/.test(String(s.run))});
if(miss.length){console.error("not implemented:",miss.join(" "));process.exit(1)}console.log("all",ids.length,"implemented")'
