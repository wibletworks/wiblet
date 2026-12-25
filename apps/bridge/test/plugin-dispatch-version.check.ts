import test from 'node:test';
import { checkDispatch } from './plugin-dispatch-stage.ts';

test('versioned consumer, paired selection and a single fenced mock dispatcher', t =>
  checkDispatch(t, 'versioned'));
