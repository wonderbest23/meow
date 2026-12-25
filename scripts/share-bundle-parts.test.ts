import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
// @ts-expect-error 배포 스크립트(.mjs)라 타입 선언이 없다
import { expandParts, shareParts } from "./share-bundle-parts.mjs";

/**
 * 서버 묶음에서 똑같은 부품을 한 벌만 남겨도(scripts/share-bundle-parts.mjs) 동작이 같은지 본다.
 * 되풀이 때문에 묶음이 클라우드플레어 한도를 넘어 배포가 막혔다(2026-12-25).
 */
const pad = `/* ${"가나다라 ".repeat(50)} */`;
const table = `(a,b,c)=>{b.exports={말:"가게 · }]) '\`",re:/[)\\]}"]+/g.source,deep:[(x)=>\`\${x}])\`]};${pad}}`;
const leansOnChunk = `(a,b,c)=>{b.exports=module.id;${pad}}`;
const leansOnThis = `(a,b,c)=>{b.exports=typeof this;${pad}}`;
const ownThis = `(a,b,c)=>{b.exports=(function(){return arguments.length+(this?1:0)}).call({},1,2);${pad}}`;
const named = `(a,b,c)=>{b.exports=outer.module.exports;${pad}}`;
const small = "(a,b,c)=>{b.exports=1}";
const chunk = (name: string, list: string) => `var require_${name}=__commonJS({"server/chunks/${name}.js"(exports2,module){"use strict";module.exports=[${list}]}});`;
const source = [
  "var outer={module:{exports:'바깥'}};var __commonJS=(cb,mod)=>function(){return mod||(0,cb[Object.keys(cb)[0]])((mod={exports:{},id:Object.keys(cb)[0]}).exports,mod),mod.exports};",
  chunk("a", `11,${table},12,${leansOnChunk},13,${leansOnThis},14,15,${ownThis},16,${named},17,${small}`),
  chunk("b", `11,${table},12,${leansOnChunk},13,${leansOnThis},14,15,${ownThis},16,${named},17,${small},18,${table.replace("가게", "다른 가게")}`),
  "var out=[require_a,require_b].map(load=>{const list=load(),got={};let ids=[];for(const x of list){if(typeof x!=='function'){ids.push(x);continue}const m={exports:{}};x({},m,m.exports);for(const id of ids)got[id]=m.exports.말?{...m.exports,deep:m.exports.deep[0]('값')}:m.exports;ids=[]}return got});",
].join("");
const run = (code: string) => JSON.parse(JSON.stringify(runInNewContext(`${code};out`, {})));

const shared = shareParts(source);
assert.equal(shared.chunks, 2);
assert.equal(shared.odd, 0);
assert.deepEqual(shared.parts, [table, ownThis, named], "두 번 나오는 큰 부품만 옮긴다 — 조각 안의 것(module · this)에 기대는 것 · 짧은 것 · 한 번만 나오는 것은 그대로");
assert.equal(shared.moved, 6);
assert.ok(shared.text.length < source.length);
assert.equal(expandParts(shared.text, shared.parts), source, "다시 펼치면 처음과 한 글자도 다르지 않다");
assert.deepEqual(run(shared.text), run(source), "부품이 내놓는 값이 전과 같다");
assert.equal(run(source)[1][12], "server/chunks/b.js", "조각마다 값이 다른 부품은 섞이지 않는다");
assert.equal(run(shared.text)[1][12], "server/chunks/b.js");

// 모양이 다른 조각은 건드리지 않는다 · 되풀이가 없으면 옮길 것이 없다(배포 스크립트는 이때 멈춘다)
const strange = `${chunk("c", `...list,11,${table}`)}${chunk("d", `...list,11,${table}`)}`;
assert.deepEqual([shareParts(strange).odd, shareParts(strange).text], [2, strange]);
assert.equal(shareParts("const a=1;").parts.length, 0);
assert.throws(() => shareParts("function $part0(){}"), /이미/);
console.log("share-bundle-parts: ok");
