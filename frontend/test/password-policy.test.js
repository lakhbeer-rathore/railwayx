import assert from 'node:assert/strict';
import test from 'node:test';
import { newPasswordError, passwordRequirements } from '../../src/auth/password-policy.mjs';

test('checklist evaluates each requirement independently', () => {
  const unmet = value => passwordRequirements.filter(rule => !rule.test(value)).map(rule => rule.label);
  assert.deepEqual(unmet('rail1!x'), ['At least 8 characters']);
  assert.match(unmet('1234567!').join(), /letter/);
  assert.match(unmet('railway!').join(), /digit/);
  assert.match(unmet('railway1 ').join(), /special character/);
  assert.deepEqual(unmet('rail12!x'), []);
});

test('counts Unicode code points, applies the byte cap and compares confirmation verbatim', () => {
  const valid = '界界界界界1! ';
  assert.equal(newPasswordError(valid, valid), null);
  assert.match(newPasswordError(valid, valid.trim()), /match/);
  const capped = 'rail1!' + 'é'.repeat(125);
  assert.equal(newPasswordError(capped, capped), null);
  assert.match(newPasswordError(capped + 'é', capped + 'é'), /256/);
});
