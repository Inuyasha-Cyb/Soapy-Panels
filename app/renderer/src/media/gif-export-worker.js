var exports = {};

importScripts("../../vendor/gifenc/gifenc.js");

var GIFEncoder = exports && exports.GIFEncoder;
var quantize = exports && exports.quantize;
var applyPalette = exports && exports.applyPalette;

function normalizeDelayMs(value) {
  var numeric = Number(value);
  if (!isFinite(numeric) || numeric <= 0) return 100;
  return Math.max(20, Math.round(numeric));
}

function findTransparentPaletteIndex(palette) {
  if (!Array.isArray(palette)) return -1;
  for (var i = 0; i < palette.length; i++) {
    var color = palette[i];
    if (Array.isArray(color) && color.length > 3 && color[3] === 0) return i;
  }
  return -1;
}

function encodeGif(width, height, frames, options) {
  if (!GIFEncoder || !quantize || !applyPalette) {
    throw new Error("GIF encoder did not load.");
  }
  var frameList = Array.isArray(frames) ? frames : [];
  if (!(width > 0) || !(height > 0) || !frameList.length) {
    throw new Error("Invalid GIF export frames.");
  }
  var opts = options || {};
  var gif = GIFEncoder();

  for (var i = 0; i < frameList.length; i++) {
    var frame = frameList[i];
    if (!frame || !frame.buffer) continue;
    var rgba = new Uint8ClampedArray(frame.buffer);
    var palette = quantize(rgba, 256, {
      format: "rgba4444",
      oneBitAlpha: 127,
      clearAlpha: true,
      clearAlphaThreshold: 0,
    });
    var index = applyPalette(rgba, palette, "rgba4444");
    var transparentIndex = findTransparentPaletteIndex(palette);
    gif.writeFrame(index, width, height, {
      palette: palette,
      delay: normalizeDelayMs(frame.delayMs),
      repeat: i === 0 ? (opts.repeat == null ? 0 : opts.repeat) : undefined,
      transparent: transparentIndex >= 0,
      transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
    });
  }

  gif.finish();
  var bytes = gif.bytes();
  return bytes.slice ? bytes.slice() : new Uint8Array(bytes);
}

self.onmessage = function (event) {
  var data = event && event.data ? event.data : {};
  if (data.type !== "encode") return;
  try {
    var output = encodeGif(data.width, data.height, data.frames, data.options || {});
    self.postMessage({ ok: true, result: { buffer: output.buffer } }, [output.buffer]);
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error && error.message ? error.message : String(error),
    });
  }
};

// Sequence exports use backpressure: one transferred frame, one acknowledgement.
// Flush compressed bytes without resetting GIF headers/palette state.
var legacyEncodeMessage = self.onmessage;
var streamingGif = null, pendingFrame = null, streamWidth = 0, streamHeight = 0, streamRepeat = 0, streamFrameIndex = 0;
function writePendingFrame() {
  if (!pendingFrame) return;
  var palette = quantize(pendingFrame.rgba, 256, { format: 'rgb565' });
  var index = applyPalette(pendingFrame.rgba, palette, 'rgb565');
  while (pendingFrame.delayMs > 0) {
    var delay = Math.min(655350, pendingFrame.delayMs);
    streamingGif.writeFrame(index, streamWidth, streamHeight, { palette: palette, delay: delay,
      repeat: streamFrameIndex++ === 0 ? streamRepeat : undefined });
    pendingFrame.delayMs -= delay;
  }
  pendingFrame = null;
}
self.onmessage = function (event) {
  var data = event.data || {};
  if (!['begin', 'frame', 'finish'].includes(data.type)) return legacyEncodeMessage(event);
  try {
    if (data.type === 'begin') {
      streamingGif = GIFEncoder(); pendingFrame = null; streamFrameIndex = 0;
      streamWidth = data.width; streamHeight = data.height; streamRepeat = data.repeat;
      if (!Number.isInteger(streamWidth) || !Number.isInteger(streamHeight) || streamWidth < 1 || streamHeight < 1 || streamWidth * streamHeight > 3840 * 2160) throw new Error('Invalid GIF dimensions');
    } else if (data.type === 'frame') {
      if (!streamingGif || !(data.buffer instanceof ArrayBuffer) || data.buffer.byteLength !== streamWidth * streamHeight * 4) throw new Error('Invalid GIF frame');
      var rgba = new Uint8Array(data.buffer), same = pendingFrame && pendingFrame.rgba.length === rgba.length;
      if (same) for (var i = 0; i < rgba.length; i++) if (rgba[i] !== pendingFrame.rgba[i]) { same = false; break; }
      if (same) pendingFrame.delayMs += data.delayMs;
      else { writePendingFrame(); pendingFrame = { rgba: rgba, delayMs: normalizeDelayMs(data.delayMs) }; }
      if (pendingFrame.delayMs >= 655350) writePendingFrame();
    } else { writePendingFrame(); streamingGif.finish(); }
    var bytes = streamingGif.bytes(); streamingGif.stream.reset();
    self.postMessage({ ok: true, buffer: bytes.buffer }, [bytes.buffer]);
    if (data.type === 'finish') streamingGif = null;
  } catch (error) { self.postMessage({ ok: false, error: error.message }); }
};
