import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ROLES, ROLE_LABEL, ROLE_LEVEL } from '../src/constants/roles.ts'
import { directs, mayGrant } from '../src/utils/roles.ts'

test('the four roles are Foundry\'s, at Foundry\'s levels and under its names', () => {
  assert.deepEqual(ROLES.map(role => ROLE_LEVEL[role]), [1, 2, 3, 4])
  assert.deepEqual(ROLES.map(role => ROLE_LABEL[role]), ['Player', 'Trusted Player', 'Assistant GM', 'Game Master'])
})

test('an Assistant GM directs the scene as a Game Master does; a Trusted Player plays in it', () => {
  assert.deepEqual(ROLES.filter(directs), ['assistant', 'gamemaster'])
})

test('a role is changed only by an Assistant GM or above, and never to one above their own', () => {
  for (const to of ROLES) {
    assert.equal(mayGrant('gamemaster', to), true, `a Game Master grants ${to}`)
    assert.equal(mayGrant('player', to), false, `a Player grants nothing, not even ${to}`)
    assert.equal(mayGrant('trusted', to), false, `a Trusted Player grants nothing, not even ${to}`)
  }
  assert.equal(mayGrant('assistant', 'assistant'), true, 'an Assistant GM may make another')
  assert.equal(mayGrant('assistant', 'trusted'), true)
  assert.equal(mayGrant('assistant', 'gamemaster'), false, 'only a Game Master makes a Game Master')
})
