const test = require('node:test');
const assert = require('node:assert/strict');
const families = require('../../app/renderer/src/fonts/local-fonts/families');
const compatibility = require('../../app/renderer/src/fonts/compatibility');
const wrapping = require('../../app/renderer/src/text/wrapping');

test('font families group weights and styles, merge coverage and migrate old favorites without mutation', () => {
  const fonts = [
    { id: 'regular', family: 'Test Regular', baseFamily: 'Test', weight: 400, style: 'normal', coverageRanges: [[65, 90]] },
    { id: 'bold', family: 'Test Bold', baseFamily: 'Test', weight: 700, style: 'normal', coverageRanges: [[91, 100]] },
    { id: 'italic', family: 'Test Italic', baseFamily: 'Test', weight: 400, style: 'italic', coverageRanges: [[200, 210]] },
  ];
  const before = structuredClone(fonts);
  const faces = families.canonicalizeFaces(fonts);
  const [entry] = families.buildPickerEntries(faces);
  assert.equal(entry.family, 'Test'); assert.equal(entry.defaultWeight, '400');
  assert.deepEqual(entry.availableWeights, ['400', '700']);
  assert.equal(entry.nearestBoldWeight, '700');
  assert.deepEqual(entry.coverageRanges, [[65, 100], [200, 210]]);
  assert.equal(families.resolveCanonicalFamily('Test Bold', faces), 'Test');
  assert.deepEqual([...families.migrateFavoriteIds(new Set(['bold', 'unrelated']), [entry])].sort(), ['family:test', 'unrelated']);
  assert.equal(families.replacePrimaryFamily('Old, serif', 'New Family'), "'New Family', serif");
  assert.deepEqual(fonts, before);
});

test('font compatibility handles composed text, marks, non-BMP letters and unknown coverage', () => {
  assert.deepEqual(compatibility.extractRelevantCodePoints('e\u0301 é 123!'), [233]);
  assert.equal(compatibility.supportsText([[233, 233]], 'e\u0301'), true);
  assert.equal(compatibility.supportsText([[65, 90]], '日本'), false);
  assert.equal(compatibility.supportsText(null, '日本'), null);
  assert.equal(compatibility.supportsText([], '123 😀'), true);
  assert.deepEqual(compatibility.extractRelevantCodePoints('𐐀'), [0x10400]);
  assert.equal(compatibility.coverageContainsCodePoint([[65, 90], [100, 120]], 95), false);
});

function context(font = '10px Test') {
  return { font, measureText(text) { return { width: [...text].length * parseInt(this.font, 10) }; } };
}

test('font readiness invalidates wrapping measured with fallback metrics', () => {
  let width = 10;
  const c = { font: '10px DelayedFont', measureText: text => ({ width: text.length * width }) };
  wrapping.clearCache();
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 50, 0, 0), ['aa bb', 'cc']);
  width = 20;
  wrapping.clearCache();
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 50, 0, 0), ['aa', 'bb', 'cc']);
});

test('wrapping preserves paragraphs, long words and distinguishes width, indent, spacing, font and text cache keys', () => {
  const c = context();
  assert.deepEqual(wrapping.wrapLines(c, '', 50, 0, 0), []);
  assert.deepEqual(wrapping.wrapLines(c, 'one\r\n\r\ntwo', 100, 0, 0), ['one', '', 'two']);
  assert.deepEqual(wrapping.wrapLines(c, 'unbreakable', 20, 0, 0), ['unbreakable']);
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 50, 0, 0), ['aa bb', 'cc']);
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 50, 0, 20), ['aa', 'bb cc']);
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 50, 2, 0), ['aa', 'bb', 'cc']);
  assert.deepEqual(wrapping.wrapLines(context('20px Test'), 'aa bb cc', 50, 0, 0), ['aa', 'bb', 'cc']);
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb cc', 80, 0, 0), ['aa bb cc']);
  assert.deepEqual(wrapping.wrapLines(c, 'aa bb dd', 50, 0, 0), ['aa bb', 'dd']);
});

test('Unicode wrapping and vertical text keep graphemes and Japanese punctuation intact', () => {
  const text = 'e\u0301👩‍👩‍👧‍👦🇲🇽';
  assert.deepEqual(wrapping.getGraphemeSegments(text), ['e\u0301', '👩‍👩‍👧‍👦', '🇲🇽']);
  assert.deepEqual(wrapping.splitVerticalText(text + '\n日本'), ['e\u0301', '👩‍👩‍👧‍👦', '🇲🇽', '', '日', '本']);
  const original = '「日本語」、文章。';
  const lines = wrapping.wrapLines(context(), original, 30, 0, 0);
  assert.equal(lines.join(''), original);
  for (const line of lines) {
    assert.doesNotMatch(line, /^[」、。]/);
    assert.doesNotMatch(line, /「$/);
  }
});

test('Japanese wrapping uses legal boundaries and minimal overflow', () => {
  const c = context();
  assert.deepEqual(wrapping.wrapLines(c, '「日本語」、文章。', 30, 0, 0), ['「日本', '語」、', '文章。']);
  assert.deepEqual(wrapping.wrapLines(c, '「日本', 10, 0, 0), ['「日', '本']);
  assert.deepEqual(wrapping.wrapLines(c, '日」、本', 10, 0, 0), ['日」、', '本']);
  assert.deepEqual(wrapping.wrapLines(c, '『「日本」』文章。', 10, 0, 0), ['『「日', '本」』', '文', '章。']);
  assert.deepEqual(wrapping.wrapLines(c, '「日」', 0, 0, 0), ['「日」']);
  assert.deepEqual(wrapping.wrapLines(c, '日本語文章', 30, 2, 0), ['日本', '語文', '章']);
  assert.deepEqual(wrapping.wrapLines(c, '日本語文章', 30, 0, 20), ['日', '本語文', '章']);
  assert.deepEqual(wrapping.wrapLines(c, '日本語文章', 30, 0, 0), ['日本語', '文章']);
  assert.deepEqual(wrapping.wrapLines(context('20px Test'), '日本語文章', 30, 0, 0), ['日', '本', '語', '文', '章']);
});

test('Japanese wrapping preserves whitespace, explicit breaks and unmatched punctuation', () => {
  const c = context();
  assert.deepEqual(wrapping.wrapLines(c, '「\r\n\r\n日本\n」\n『', 20, 0, 0), ['「', '', '日本', '」', '『']);
  for (const text of ['日本  A B', '  「日本」  test ', '日\t本', '」日本「', '「『【']) {
    assert.equal(wrapping.wrapLines(c, text, 20, 0, 0).join(''), text);
  }
});

test('Japanese wrapping never separates graphemes at automatic boundaries', () => {
  const c = context();
  const text = '「e\u0301👩‍👩‍👧‍👦🇲🇽日本」';
  const original = wrapping.getGraphemeSegments(text);
  for (const width of [1, 10, 20, 30, 50, 100, 400]) {
    const lines = wrapping.wrapLines(c, text, width, 0, 0);
    assert.deepEqual(lines.flatMap(line => wrapping.getGraphemeSegments(line)), original);
    for (let i = 0; i < lines.length; i++) {
      if (i < lines.length - 1) assert.doesNotMatch(lines[i], /「$/);
      if (i > 0) assert.doesNotMatch(lines[i], /^」/);
    }
  }
});
