import test from 'node:test';
import { checkDispatch } from './plugin-dispatch-stage.ts';

test('historical consumer, paired selection and a single fenced mock dispatcher', t =>
  checkDispatch(t, 'historical'));
