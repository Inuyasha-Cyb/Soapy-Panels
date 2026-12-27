const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyWaylandEnvironment, verifyWaylandSurface } = require('../../tools/testing/wayland-evidence');
const env = { SOAPY_TEST_OZONE_PLATFORM: 'wayland', WAYLAND_DISPLAY: 'soapy-test',
  SOAPY_TEST_PARENT_NETNS: 'parent', SOAPY_TEST_WAYLAND_SCALE: '2' };
const interfaces = { lo: [{ internal: true }] };
test('native Wayland evidence requires real isolation, no X display and compositor scaling', () => {
  assert.equal(verifyWaylandEnvironment(env, interfaces, 'child').scale, 2);
  for (const changes of [{ DISPLAY: ':1' }, { WAYLAND_DISPLAY: '' }, { SOAPY_TEST_OZONE_PLATFORM: 'x11' },
    { SOAPY_TEST_PARENT_NETNS: '' }, { SOAPY_TEST_SCALE_FACTOR: '2' }, { SOAPY_TEST_WAYLAND_SCALE: '1.5' }])
    assert.throws(() => verifyWaylandEnvironment({ ...env, ...changes }, interfaces, 'child'));
  assert.throws(() => verifyWaylandEnvironment(env, interfaces, 'parent'));
  assert.throws(() => verifyWaylandEnvironment(env, { ...interfaces, eth0: [] }, 'child'));
});
test('a requested Wayland flag is insufficient without surface protocol evidence', () => {
  assert.throws(() => verifyWaylandSurface('running --ozone-platform=wayland'));
  verifyWaylandSurface('[123] -> wl_surface@19.commit()');
  verifyWaylandSurface('[123] -> wl_surface#19.commit()');
});
