#!/usr/bin/env node
// Says so in words when Node is too old for the rest. It can’t use anything new itself.
var has = process.versions.node.split('.').map(Number);
if (has[0] < 22 || has[0] === 22 && has[1] < 15) {
  console.error('Wiblet needs Node 22.15 or newer, and this is ' + process.versions.node + '. Get it at https://nodejs.org');
  process.exitCode = 1;
} else import('./cli.js');
