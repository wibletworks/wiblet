import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { isValidElement, type ComponentProps } from 'react';
import { AttentionPanel } from '../connected/attention-card.tsx';
import { mountAttention } from '../connected/attention-mount.tsx';
import type { View } from '../../../internal/operations/attention.ts';

test('private slot hides wrong selection and discards late results on logout',async () => {
  let calls=0,disposed=0;
  const item: View = { stage:'test',resource:'aa112233-1234-4123-8111-112233445566',version:3,
    phase:'open',evidence:'unknown',delivery:'unverified',deadline:1800000,observed:0,
    freshness:'stale',review:'duty-owner',next:['request'] };
  const slot = { childNodes:[] } as unknown as HTMLElement;
  let run!: ComponentProps<typeof AttentionPanel>['run'];
  const close=mountAttention(slot,item.resource,'session',async () => {
    calls++;
    return calls===1 ? { ...item,resource:'other' } : item;
  },()=>({
    render(element) {
      assert.ok(isValidElement<ComponentProps<typeof AttentionPanel>>(element));
      assert.equal(element.type,AttentionPanel);
      run=element.props.run;
    },
    unmount(){ disposed++; },
  }));
  assert.equal(await run('status',{}),null);
  assert.deepEqual(await run('status',{}),item);
  const pending=run('status',{});
  close();
  close();
  assert.equal(await pending,null);
  assert.equal(await run('status',{}),null);
  assert.equal(disposed,1);
  assert.equal(calls,3);
  assert.throws(()=>mountAttention(slot,item.resource,'',run));
});

test('private panel bundles for the browser without server dependencies',async () => {
  const result=await build({ bundle:true,write:false,platform:'browser',jsx:'automatic',target:'es2022',
    format:'iife',entryPoints:[fileURLToPath(new URL('../connected/attention-mount.tsx',import.meta.url))],
    define:{'process.env.NODE_ENV':'"production"'} });
  assert.equal(result.outputFiles.length,1);
});
