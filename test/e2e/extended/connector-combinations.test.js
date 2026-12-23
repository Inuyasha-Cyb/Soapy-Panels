const test = require('node:test');
const { extendedCases } = require('../../support/shape-matrix');
const { runShapeMatrix } = require('../../support/shape-render-checks');

test('extended connector combinations', { timeout: 900000 }, t => runShapeMatrix(t, extendedCases()));
