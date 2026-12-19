const gradient = (type = 'linear') => ({
  type, angle: 35, center: { x: 0.5, y: 0.5 }, radius: 1,
  stops: [{ position: 0, color: '#ff0000' }, { position: 1, color: '#0000ff' }],
});

function bubble(id, overrides = {}) {
  const tail = {
    id: `${id}-tail`, enabled: true, style: 'regular',
    baseX: 0, baseY: 30, tipX: 35, tipY: 95,
    curve: { independentSides: true, smoothing: 70, points: [
      { id: `${id}-point`, left: { t: 0.4, offset: 18 }, right: { t: 0.6, offset: -12 } },
    ] },
  };
  return {
    id, type: 'speech', x: 100, y: 100, w: 160, h: 100, rot: 45,
    text: 'Café 日本語', font: 'Figtree, sans-serif', fontSize: 24,
    fill: '#ff0000', fillA: 0.5, fillGradient: gradient(),
    stroke: '#222222', strokeW: 3, mergedWith: [], mergeStyle: 'legacy',
    tail, tails: [tail], activeTailId: tail.id, ...overrides,
  };
}

function graph() {
  const a = bubble('a', { mergedWith: ['b'], mergeStyle: 'merge2' });
  const b = bubble('b', { x: 220, mergedWith: ['a'], mergeStyle: 'merge2' });
  const extra = bubble('extra', {
    type: 'soloTail', tailOnly: true, text: '',
    extraTailAutoTargetId: 'a', extraTailAutoColorSourceId: 'b', mergedWith: ['a'],
  });
  a.tail.style = 'connector'; a.tail.connectorSolo = true; a.tail.endTargetId = 'c';
  const c = bubble('c', { x: 400 });
  c.tail.style = 'connector'; c.tail.connectorSolo = true; c.tail.endTargetId = 'a';
  return [a, b, extra, c, bubble('unrelated', { x: 600 })];
}

module.exports = { bubble, graph, gradient };
