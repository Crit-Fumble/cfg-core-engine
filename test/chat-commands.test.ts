import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseChat } from '../src/utils/chat-commands.ts'

/** Each line, the command Foundry reads it as, and what it matched after the command. */
const LINES: [string, string, string[]][] = [
  ['/r 1d20 + 5 # to hit', 'roll', ['1d20 + 5 ', ' to hit']],
  ['/roll 4d6kh3', 'roll', ['4d6kh3', '']],
  ['/gmr 1d20', 'gmroll', ['1d20', '']],
  ['/gmroll 1d6', 'gmroll', ['1d6', '']],
  ['/br 1d20', 'blindroll', ['1d20', '']],
  ['/blindroll 1d20', 'blindroll', ['1d20', '']],
  ['/sr 1d4', 'selfroll', ['1d4', '']],
  ['/pr 2d6', 'publicroll', ['2d6', '']],
  ['/publicroll 2d6', 'publicroll', ['2d6', '']],
  ['/ic Hail, friend.', 'ic', ['Hail, friend.']],
  ['/ooc brb', 'ooc', ['brb']],
  ['/em bows.', 'emote', ['bows.']],
  ['/me waves', 'emote', ['waves']],
  ['/w Ash a secret', 'whisper', ['Ash', 'a secret']],
  ['/whisper [Ash, Bo] for you two', 'whisper', ['[Ash, Bo]', 'for you two']],
  ['/reply noted', 'reply', ['noted']],
  ['/gm I pocket it', 'gm', ['I pocket it']],
  ['/players look sharp', 'players', ['look sharp']],
  ['/m Hail', 'macro', ['Hail']],
  ['/act I try the door', 'act', ['I try the door']],
  ['/p meet at the gate', 'party', ['meet at the gate']],
  ['/party on my way', 'party', ['on my way']],
  ['/nope at all', 'invalid', []],
  ['Hello there', 'none', ['Hello there']],
]

test('a line is read as Foundry\'s chat reads it, in its order, the dice commands before the rest', () => {
  for (const [line, command, after] of LINES) {
    const read = parseChat(line)
    assert.equal(read.command, command, line)
    if (command === 'invalid') continue
    assert.deepEqual([...read.matches[0]!.slice(2)].map(part => part ?? ''), after, line)
  }
})

test('dice on several lines roll once a line; a roll command must start the first', () => {
  const read = parseChat('/r 1d4\n/r 1d6 # second')
  assert.equal(read.command, 'roll')
  assert.deepEqual(read.matches.map(match => match[2]), ['1d4', '1d6 '])
  assert.equal(parseChat('hello\n/r 1d4').command, 'none')
})
