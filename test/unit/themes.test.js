const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveThemePreference,
  getThemeClassNames,
  canUseTheme,
} = require('../../app/renderer/src/ui/themes');

test('Graphite is the default on both system appearances and explicit choices win', () => {
  for (const systemTheme of ['light', 'dark']) {
    for (const desiredTheme of [null, 'missing']) {
      const result = resolveThemePreference({
        systemTheme,
        desiredTheme,
        hasPremiumThemes: false,
      });
      assert.equal(result.activeTheme, 'graphite');
      assert.equal(result.freeFallback, 'graphite');
    }
    for (const desiredTheme of ['light', 'dark', 'system']) {
      assert.equal(
        resolveThemePreference({ desiredTheme, systemTheme }).activeTheme,
        desiredTheme === 'system' ? systemTheme : desiredTheme,
      );
    }
  }
  assert.deepEqual(getThemeClassNames('graphite'), [
    'theme-dark',
    'theme-graphite',
  ]);
});

test('Every saved Linux theme is available without an entitlement', () => {
  assert.equal(canUseTheme('graphite', false), true);
  const stored = { desiredTheme: 'sakura', freeFallback: 'dark' };
  assert.equal(resolveThemePreference(stored).activeTheme, 'sakura');
  assert.equal(
    resolveThemePreference({ ...stored, hasPremiumThemes: true }).activeTheme,
    'sakura',
  );
});
