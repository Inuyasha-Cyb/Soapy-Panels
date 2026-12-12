const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveAppCapabilities } = require('../../app/shared/app-editions');
const video = require('../../app/renderer/src/media/video');
const themes = require('../../app/renderer/src/ui/themes');

test('Linux grants every MP4 combination and theme without an entitlement', () => {
  for (const status of [
    null,
    {},
    { available: false, hasActivePlus: false, hasPremiumThemes: false },
  ]) {
    const capabilities = deriveAppCapabilities('linux-community', status);
    assert.equal(capabilities.storePurchasesEnabled, false);
    for (const resolutionId of ['1080p', '1440p', '4k'])
      for (const fps of [30, 60]) {
        const options = {
          resolutionId,
          fps,
          canvasWidth: 3840,
          canvasHeight: 2160,
          hasPremiumMp4Export: capabilities.premiumMp4Export,
        };
        const quality = video.resolveMp4ExportQuality(options);
        assert.equal(quality.allowed, true);
        assert.equal(
          video.validateMp4ExportQualityAccess({
            ...options,
            width: quality.width,
            height: quality.height,
          }).allowed,
          true,
        );
      }
    for (const theme of themes.getThemes())
      assert.equal(
        themes.canUseTheme(theme.id, capabilities.premiumThemes),
        true,
      );
  }
});

test('Windows keeps free MP4 limits and paid access', () => {
  for (const hasActivePlus of [false, true]) {
    const capabilities = deriveAppCapabilities('windows-store', {
      hasActivePlus,
    });
    for (const resolutionId of ['1080p', '1440p', '4k'])
      for (const fps of [30, 60]) {
        const options = {
          resolutionId,
          fps,
          canvasWidth: 3840,
          canvasHeight: 2160,
          hasPremiumMp4Export: capabilities.premiumMp4Export,
        };
        const quality = video.resolveMp4ExportQuality(options);
        const allowed =
          hasActivePlus || (resolutionId === '1080p' && fps === 30);
        assert.equal(quality.allowed, allowed);
        const validate = () =>
          video.validateMp4ExportQualityAccess({
            ...options,
            width: quality.width,
            height: quality.height,
          });
        if (allowed) assert.equal(validate().allowed, true);
        else
          assert.throws(validate, {
            code: video.MP4_EXPORT_PLUS_REQUIRED_ERROR_CODE,
          });
      }
  }
});

test('free Linux access retains technical dimension safeguards', () => {
  const quality = video.resolveMp4ExportQuality({
    resolutionId: '4k',
    fps: 60,
    canvasWidth: 40,
    canvasHeight: 40,
    hasPremiumMp4Export: true,
  });
  assert.equal(quality.allowed, true);
  assert.equal(quality.dimensionsSupported, false);
  assert.equal(
    quality.dimensionErrorCode,
    video.MP4_EXPORT_DIMENSION_ERROR_CODE,
  );
});
