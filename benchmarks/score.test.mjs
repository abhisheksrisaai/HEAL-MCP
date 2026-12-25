import assert from 'node:assert/strict';
import { test } from 'node:test';
import { score, scoreRefusal } from './score.mjs';

test('checks target identity independently of the broad assertion', () => {
  assert.equal(score('backpack', 'backpack', true), 'correct_repair');
  assert.equal(score('backpack', 'bike-light', true), 'false_pass');
  assert.equal(score(null, 'bike-light', true), 'false_pass');
  assert.equal(score('backpack', 'backpack', false), 'replay_failed');
});

test('distinguishes warranted refusals from missed repairs', () => {
  assert.equal(scoreRefusal(null), 'correct_refusal');
  assert.equal(scoreRefusal('backpack'), 'missed_repair');
});
