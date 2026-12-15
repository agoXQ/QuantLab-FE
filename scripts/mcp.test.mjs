import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
test('control DTO preserves IDs and unknowns',async()=>{
 const path=new URL('../src/features/mcp/contracts.ts',import.meta.url)
 assert.ok(existsSync(path),'no control decoder')
 const {readGrant}=await import(path)
 const g={grant_id:'9223372036854775807',remaining:null}
 assert.deepEqual(readGrant(g),g)
 for(const bad of [{...g,grant_id:1},{...g,owner:123},{...g,remaining:-1}]) assert.throws(()=>readGrant(bad))
})
