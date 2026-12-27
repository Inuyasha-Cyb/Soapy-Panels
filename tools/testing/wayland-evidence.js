const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

function verifyWaylandEnvironment(environment = process.env, interfaces = os.networkInterfaces(),
  namespace = fs.readlinkSync('/proc/self/ns/net')) {
  assert.equal(environment.SOAPY_TEST_OZONE_PLATFORM, 'wayland');
  assert.ok(!environment.DISPLAY, 'An X11 display must not be available to the application');
  assert.ok(environment.WAYLAND_DISPLAY, 'Wayland socket is required');
  assert.ok(environment.SOAPY_TEST_PARENT_NETNS, 'Parent namespace identity is required');
  assert.notEqual(namespace, environment.SOAPY_TEST_PARENT_NETNS, 'Network namespace must be isolated');
  assert.deepEqual(Object.keys(interfaces), ['lo'], 'Only loopback networking may be available');
  assert.ok(interfaces.lo.every(address => address.internal));
  const scale = Number(environment.SOAPY_TEST_WAYLAND_SCALE);
  assert.ok([1, 2].includes(scale), 'Compositor scale must be 1 or 2');
  assert.ok(!environment.SOAPY_TEST_SCALE_FACTOR, 'Do not emulate compositor scaling with a Chromium flag');
  return { backend: 'wayland', scale, networkIsolated: true,
    compositorVersion: environment.SOAPY_TEST_COMPOSITOR_VERSION };
}

function verifyWaylandSurface(log) {
  assert.match(log, /wl_surface(?:@|#)\d+\.commit\(/,
    'Native Wayland surface commits must be observed; a requested flag is not proof');
}

module.exports = { verifyWaylandEnvironment, verifyWaylandSurface };
