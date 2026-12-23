const { gradient } = require('./bubble-fixtures');

const shapes = ['speech', 'round', 'square', 'hexagon', 'polygon', 'shout', 'yell', 'burst', 'wavy', 'wavy2', 'text', 'thought3', 'thought', 'thought2', 'thought4', 'arrow', 'triangle', 'heart', 'star', 'waterdrop', 'connectorSoloBubble'];
const rotations = [0, 45, 90, 135, 180, 225, 270, 315];
const appearances = ['matching', 'contrasting', 'linear', 'radial'];
const defaults = { shape: 'speech', variant: 'current', rotation: 0, appearance: 'matching', alpha: 1, outline: 'solid', topology: 'single', zoom: 100, bend: 0 };

function coreCases() {
  return [
    ...shapes.map((shape, i) => ({ ...defaults, shape, rotation: rotations[i % 8], appearance: appearances[i % 4], tailStyle: ['regular', 'wavy', 'cloud'][i % 3] })),
    ...['single', 'multiple', 'standalone', 'merged2', 'merged3', 'chain', 'cycle'].map((topology, i) => ({
      ...defaults, topology, tailStyle: 'connector', variant: 'current',
      rotation: [0, 45, 90, 135, 180, 270, 359.9][i], appearance: appearances[i % 4],
      alpha: [1, 0.5, 0][i % 3], zoom: [50, 100, 200][i % 3],
      outline: ['solid', 'broken', 'double'][i % 3], bend: i % 2 ? 0 : 30,
    })),
    ...[89.9, 90.1].map(rotation => ({ ...defaults, tailStyle: 'connector', rotation, topology: 'chain', appearance: 'linear', bend: -30 })),
  ];
}

const pairDimensions = {
  shape: ['speech', 'square', 'wavy', 'burst'],
  rotation: rotations, appearance: appearances, alpha: [1, 0.5, 0],
  outline: ['solid', 'broken', 'double'],
  topology: ['single', 'multiple', 'standalone', 'merged2', 'merged3', 'chain', 'cycle'],
  zoom: [50, 100, 200], bend: [-30, 0, 30],
};

function pairs(row, keys) {
  const result = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    result.push(JSON.stringify([keys[i], row[keys[i]], keys[j], row[keys[j]]]));
  }
  return result;
}

// Construct candidates for every pair, plus a fixed pseudo-random pool for compact coverage.
// No clock or system randomness: failures keep the same case numbers on every run.
function pairwise(dimensions = pairDimensions) {
  const keys = Object.keys(dimensions), candidates = [], base = Object.fromEntries(keys.map(k => [k, dimensions[k][0]]));
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    for (const a of dimensions[keys[i]]) for (const b of dimensions[keys[j]]) candidates.push({ ...base, [keys[i]]: a, [keys[j]]: b });
  }
  let seed = 0x5a0f2026;
  for (let i = 0; i < 512; i++) {
    const row = {};
    for (const key of keys) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; row[key] = dimensions[key][Math.floor(seed / 4294967296 * dimensions[key].length)]; }
    candidates.push(row);
  }
  const uncovered = new Set(candidates.flatMap(row => pairs(row, keys)));
  const pending = candidates.map(row => ({ row, pairs: pairs(row, keys) })), result = [];
  while (uncovered.size) {
    let best = null, score = 0;
    for (const candidate of pending) {
      const count = candidate.pairs.reduce((n, pair) => n + Number(uncovered.has(pair)), 0);
      if (count > score) { best = candidate; score = count; }
    }
    if (!best) throw new Error('Incomplete pairwise coverage');
    result.push(best.row); for (const pair of best.pairs) uncovered.delete(pair);
  }
  return result;
}

function extendedCases() {
  const exhaustive = [];
  for (const rotation of rotations) for (const appearance of appearances) {
    exhaustive.push({ ...defaults, rotation, appearance, tailStyle: 'connector', topology: 'chain' });
  }
  return [...exhaustive, ...pairwise().map(row => ({ ...defaults, ...row, variant: 'current', tailStyle: 'connector' }))];
}

function makeScene(templates, settings) {
  const c = { ...defaults, ...settings };
  function make(id, x, y) {
    const b = structuredClone(templates[c.shape]);
    Object.assign(b, { id, x, y, w: 180, h: 120, rot: c.rotation, text: c.shape === 'text' ? 'Text' : '',
      font: 'Figtree, sans-serif', fontSize: 24, trembleEnabled: false, trembleSeed: 12345,
      fill: '#ff0000', fillA: c.alpha, stroke: '#222222', strokeA: c.alpha, strokeW: 4,
      textA: c.alpha, tailOnlyFillA: c.alpha, tailOnlyStrokeA: c.alpha,
      fillGradient: ['linear', 'radial'].includes(c.appearance) ? gradient(c.appearance) : null,
      strokeStyle: c.outline === 'broken' ? 'broken' : 'solid', strokeDash: 8, strokeGap: 4,
      doubleOutlineEnabled: c.outline === 'double', stroke2: '#00ff00',
      mergedWith: [], mergeStyle: 'legacy',
    });
    const tail = structuredClone(b.tail);
    Object.assign(tail, { id: `${id}-tail`, enabled: c.shape !== 'text', style: c.tailStyle || 'regular',
      ax: 70, ay: 0, lx: 140, ly: 0, width: 30, wL: 15, wR: 15,
      freeAttach: true, connectorSolo: true, endTargetId: null, endAx: null, endAy: null,
      outlineEnabled: c.appearance === 'contrasting', outlineColor: '#00ffff', outlineOpacity: c.alpha,
      outlineWidth: 4, outlineStyle: c.outline === 'broken' ? 'broken' : 'solid',
    });
    if (tail.curve && (tail.style !== 'connector' || tail.connectorSolo)) {
      tail.curve.independentSides = c.bend !== 0;
      for (const p of tail.curve.points) { p.left.offset = c.bend; p.right.offset = -c.bend; }
      tail.curve.left = { ...tail.curve.points[0].left }; tail.curve.right = { ...tail.curve.points[0].right };
    }
    b.tail = tail; b.tails = [tail]; b.activeTailId = tail.id;
    return b;
  }
  const a = make('a', 240, 300), result = [a];
  if (c.topology === 'multiple') {
    const tail = structuredClone(a.tail); Object.assign(tail, { id: 'a-second-tail', ax: -70, lx: -140 });
    a.tails.push(tail); a.tail = tail; a.activeTailId = tail.id;
  }
  if (c.topology === 'standalone') { a.type = 'soloTail'; a.tailOnly = true; }
  if (c.topology.startsWith('merged')) {
    const count = c.topology === 'merged3' ? 3 : 2;
    for (let i = 1; i < count; i++) result.push(make(String.fromCharCode(97 + i), 240 + i * 90, 300));
    for (const b of result) { b.mergedWith = result.filter(other => other !== b).map(other => other.id); b.mergeStyle = 'merge2'; }
  }
  if (c.topology === 'chain' || c.topology === 'cycle' || c.tailStyle === 'connector' && c.topology === 'single') {
    result.push(make('b', 500, 300));
    a.tail.endTargetId = 'b'; a.tail.endAx = -70; a.tail.endAy = 0;
    result[1].tail.enabled = false;
    if (c.topology !== 'single') {
      result.push(make('c', 610, 470)); result[1].tail.enabled = true;
      result[1].tail.endTargetId = 'c'; result[1].tail.endAx = -70; result[1].tail.endAy = 0;
      result[2].tail.enabled = c.topology === 'cycle';
      if (c.topology === 'cycle') { result[2].tail.endTargetId = 'a'; result[2].tail.endAx = -70; result[2].tail.endAy = 0; }
    }
  }
  if (c.appearance === 'contrasting') {
    result.forEach((b, i) => { b.fill = i % 2 ? '#00ffff' : '#ff0000'; b.separateTailColorEnabled = true; b.tailSeparateColor = '#00ffff'; b.tailSeparateColorOpacity = c.alpha; });
  }
  return { bg: { w: 1000, h: 800, color: '#ffffff', opacity: 0, images: [] }, bubbles: result, savedStyles: [] };
}

module.exports = { shapes, rotations, appearances, coreCases, extendedCases, pairwise, pairDimensions, pairs, makeScene };
