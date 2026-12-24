import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goneFrom, movedFrom } from '../connected/served-at.ts';

const at = (place: string, path: string) => ({ place, path }), old = at('Test site', '/old'), live = at('Production', '/old');

test('a new address says where the page is now, on each stage that has it elsewhere', () => {
  assert.equal(movedFrom([], '/new'), null); assert.equal(movedFrom([old], '/old'), null);
  assert.equal(movedFrom([old], '/new'), 'Test site has this page at /old. That address stops working there once this is published.');
  assert.equal(movedFrom([at('Development', '/new'), old], '/new'), movedFrom([old], '/new'), 'one that has it there already isn’t named');
  assert.equal(movedFrom([old, live], '/new'), 'Test site and Production have this page at /old. That address stops working on a stage once this is published there.');
  assert.equal(movedFrom([old, at('Production', '/older')], '/new'), 'Test site has this page at /old. Production has this page at /older. Each address stops working on a stage once this is published there.');
});

test('taking a page off the site says what visitors of each stage get', () => {
  assert.equal(goneFrom([], true), '');
  assert.equal(goneFrom([old], false), 'Once this is published, visitors get “Page not found” at /old, and nothing sends them on.', 'with one place nobody has to be told which');
  assert.equal(goneFrom([live], true), 'Once this is published, visitors get “Page not found” at /old on Production, and nothing sends them on.');
  assert.match(goneFrom([old, live], true), /where the page was, and nothing sends them on\. It is at \/old on Test site and Production\.$/);
  assert.match(goneFrom([old, at('Production', '/older')], true), / It is at \/old on Test site and \/older on Production\.$/);
});
