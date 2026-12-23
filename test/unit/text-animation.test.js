const test = require('node:test');
const assert = require('node:assert/strict');
const animation = require('../../app/renderer/src/text/animation');
const styles = require('../../app/renderer/src/bubbles/saved-styles');

const bubble = (text, extra = {}) => ({
  text,
  textAnimation: {
    effect: 'typewriter',
    charactersPerSecond: 2,
    delayMs: 500,
    ...extra,
  },
});

test('typewriter boundaries are deterministic and completed text holds until replay', () => {
  const b = bubble('AB');
  for (const time of [-1, 0, 499, 500, 999])
    assert.equal(animation.visibleEnd(b, time), 0);
  assert.equal(animation.visibleEnd(b, 1000), 1);
  assert.equal(animation.visibleEnd(b, 1499), 1);
  assert.equal(animation.visibleEnd(b, 1500), 2);
  assert.equal(animation.visibleEnd(b, 99999), 2);
  assert.equal(animation.visibleEnd(b, 0), 0);
  assert.equal(
    animation.visibleEnd(b, null),
    2,
    'static rendering has complete text',
  );
  assert.equal(animation.completionMs(b), 1500);
  assert.equal(animation.durationMs([b]), 2500);
});

test('whole graphemes reveal together; spaces take time and line breaks do not', () => {
  const b = bubble('e\u0301 👩‍👩‍👧‍👦\r\n日', { delayMs: 0, charactersPerSecond: 1 });
  assert.equal(animation.characterEnds(b.text).length, 4);
  assert.equal(b.text.slice(0, animation.visibleEnd(b, 1000)), 'e\u0301');
  assert.equal(b.text.slice(0, animation.visibleEnd(b, 2000)), 'e\u0301 ');
  assert.equal(b.text.slice(0, animation.visibleEnd(b, 3000)), 'e\u0301 👩‍👩‍👧‍👦');
  assert.equal(animation.completionMs(b), 4000);
  assert.deepEqual(animation.visibleLines(b, ['e\u0301 👩‍👩‍👧‍👦', '日'], 3000), [
    'e\u0301 👩‍👩‍👧‍👦',
    '',
  ]);
});

test('line mapping preserves wrapping spaces, repeated words, blank lines and vertical clusters', () => {
  const b = bubble('one one\n\n👩‍👩‍👧‍👦!', { delayMs: 0, charactersPerSecond: 1 });
  assert.deepEqual(animation.visibleLines(b, ['one', 'one', '', '👩‍👩‍👧‍👦!'], 5000), [
    'one',
    'o',
    '',
    '',
  ]);
  assert.deepEqual(animation.visibleLines(b, ['one', 'one', '', '👩‍👩‍👧‍👦!'], 8000), [
    'one',
    'one',
    '',
    '👩‍👩‍👧‍👦',
  ]);
  const vertical = bubble('e\u0301日', { delayMs: 0, charactersPerSecond: 1 });
  assert.deepEqual(animation.visibleLines(vertical, ['e\u0301', '日'], 1000), [
    'e\u0301',
    '',
  ]);
});

test('duration includes only nonempty enabled bubbles and the last reading pause', () => {
  assert.equal(
    animation.durationMs([bubble(''), bubble('\n\r\n'), { text: 'Static' }]),
    0,
  );
  assert.equal(
    animation.durationMs([bubble('AB'), bubble('C', { delayMs: 5000 })]),
    6500,
  );
  assert.equal(animation.durationMs([bubble('AB', { effect: 'none' })]), 0);
  assert.deepEqual(
    animation.normalize({
      effect: 'unknown',
      charactersPerSecond: NaN,
      delayMs: Infinity,
    }),
    animation.normalize(),
  );
  assert.equal(
    animation.normalize({ charactersPerSecond: -1, delayMs: -1 })
      .charactersPerSecond,
    1,
  );
  assert.equal(animation.normalize({ delayMs: -1 }).delayMs, 0);
});

test('saved visual styles exclude animation and preserve target timing', () => {
  const source = bubble('source');
  const style = styles.createSavedStyleSnapshot(source);
  assert.equal(style.textAnimation, undefined);
  const target = bubble('target', { delayMs: 3000 });
  const expected = structuredClone(target.textAnimation);
  const applied = styles.applySavedStyleToBubble(target, {
    ...style,
    textAnimation: source.textAnimation,
  });
  assert.deepEqual(applied.textAnimation, expected);
});

test('dialogue starts at predecessor typing completion, after entrance and before its exit', () => {
  const a = {
    ...bubble('AB', {
      delayMs: 100,
      entrance: 'fade',
      fadeInMs: 400,
      holdMs: 5000,
    }),
    id: 'a',
  };
  const b = {
    ...bubble('C', {
      delayMs: 200,
      startAfterBubbleId: 'a',
      entrance: 'instant',
      holdMs: 0,
    }),
    id: 'b',
  };
  const schedule = animation.compile([b, a]);
  assert.equal(schedule.nodes.get('a').typingEndMs, 1500);
  assert.equal(schedule.nodes.get('b').startMs, 1700);
  assert.equal(schedule.durationMs, 6500);
  const at = (t, id) => animation.evaluate(schedule, t).get(id);
  assert.equal(at(99, 'a').opacity, 0);
  assert.equal(at(300, 'a').opacity, 0.5);
  assert.equal(at(500, 'a').visibleEnd, 0);
  assert.equal(at(1000, 'a').visibleEnd, 1);
  assert.equal(at(1699, 'b').visible, false);
  assert.equal(at(1700, 'b').visible, true);
  assert.equal(at(2200, 'b').visibleEnd, 1);
});

test('erase, exit, repeat gaps and final exit share the same deterministic timeline', () => {
  const b = {
    ...bubble('e\u0301👩‍👩‍👧‍👦', {
      delayMs: 0,
      holdMs: 500,
      erase: true,
      eraseCharactersPerSecond: 4,
      exit: 'fade',
      fadeOutMs: 200,
    }),
    id: 'b',
  };
  const schedule = animation.compile([b], {
    repeatCount: 2,
    repeatDelayMs: 300,
  });
  const at = (t) => animation.evaluate(schedule, t).get('b');
  assert.equal(schedule.cycleMs, 2200);
  assert.equal(schedule.durationMs, 4700);
  assert.equal(at(1500).visibleEnd, b.text.length);
  assert.equal(at(1750).visibleEnd, 2);
  assert.equal(at(2000).visibleEnd, 0);
  assert.equal(at(2100).opacity, 0.5);
  assert.equal(at(2200).visible, false);
  assert.equal(at(2499).visible, false);
  assert.equal(at(2500).visible, true);
  assert.equal(at(3000).visibleEnd, 2);
  assert.equal(at(4700).visible, false);
  assert.equal(at(100000).visible, false);
  assert.equal(
    at(1750).visibleEnd,
    2,
    'backwards seeks have no playback state',
  );
});

test('invalid dependency cycles fall back deterministically and cannot be selected', () => {
  const a = { ...bubble('a', { startAfterBubbleId: 'b' }), id: 'a' };
  const b = { ...bubble('b', { startAfterBubbleId: 'a' }), id: 'b' };
  const missing = {
    ...bubble('c', { startAfterBubbleId: 'deleted' }),
    id: 'c',
  };
  const schedule = animation.compile([a, b, missing]);
  assert.equal(schedule.warnings.length, 3);
  assert.equal(schedule.nodes.get('a').startMs, 500);
  assert.equal(schedule.nodes.get('b').startMs, 500);
  assert.equal(animation.canFollow([a, b], 'a', 'b'), false);
  assert.equal(animation.canFollow([a, b], 'a', 'a'), false);
  b.textAnimation.startAfterBubbleId = null;
  assert.equal(animation.canFollow([a, b], 'a', 'b'), true);
  assert.equal(animation.canFollow([a, b], 'b', 'a'), false);
  b.textAnimation.effect = 'none';
  assert.equal(animation.compile([a, b]).nodes.get('a').startMs, 500);
  assert.equal(animation.canFollow([a, b], 'a', 'b'), false);
});

test('long imported sequences compile without recursion and untrusted timing is bounded', () => {
  const bubbles = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i),
    ...bubble('X', {
      delayMs: 0,
      startAfterBubbleId: i ? String(i - 1) : null,
    }),
  }));
  assert.equal(animation.compile(bubbles.reverse()).durationMs, 5001000);
  assert.deepEqual(
    animation.normalizePlayback({ repeatCount: Infinity, repeatDelayMs: -1 }),
    { repeatCount: 1, repeatDelayMs: 0 },
  );
});

test('page playback survives serialization and group duplication remaps only internal dialogue links', () => {
  const serialization = require('../../app/renderer/src/project/serialization');
  const duplication = require('../../app/renderer/src/bubbles/duplication');
  const playback = { repeatCount: 3, repeatDelayMs: 500 };
  const data = { bg: {}, bubbles: [], animationPlayback: playback };
  assert.deepEqual(
    serialization.normalizeProjectData(data).animationPlayback,
    playback,
  );
  const source = { ...bubble('a', { startAfterBubbleId: 'parent' }), id: 'a' };
  const clone = duplication._private.cloneBubbleForDuplicate;
  const options = { uid: () => 'tail' };
  assert.equal(
    clone(source, { a: 'copy', parent: 'parent-copy' }, options).textAnimation
      .startAfterBubbleId,
    'parent-copy',
  );
  assert.equal(
    clone(source, { a: 'copy' }, options).textAnimation.startAfterBubbleId,
    null,
  );
});
