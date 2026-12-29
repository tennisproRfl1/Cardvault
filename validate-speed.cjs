const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=path=>fs.readFileSync(path,'utf8');
const manifest=JSON.parse(read('catalogue-parts/manifest.json'));
const cards=manifest.flatMap(part=>JSON.parse(read('catalogue-parts/'+part)));
const ids=new Set(cards.map(card=>card.id));
assert.equal(ids.size,cards.length,'Duplicate catalogue IDs');
for(const id of ['swsh4.5sv-SV110','swsh4.5sv-SV107','swsh3-20','swsh1-49']){
  const card=cards.find(item=>item.id===id);
  assert.ok(card?.image,'Missing image for '+id);
}
const signatures=JSON.parse(read('fallback-signatures.json'));
for(const [id,hash] of signatures){
  assert.ok(ids.has(id),'Unknown signature ID '+id);
  assert.equal(Buffer.from(hash,'base64').length,144,'Invalid signature '+id);
}
for(const file of ['scanner-speed.js','app-fast.js'])new vm.Script(read(file),{filename:file});
const html=read('cardtrellis-speed-preview.html');
for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
assert.ok(html.includes('batchScan'));
console.log('Validated',cards.length,'catalogue records and',signatures.length,'additional signatures');
