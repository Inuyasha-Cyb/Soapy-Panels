(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SoapyPanels.media.pageTransitions = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function vertex(u, v, progress, width, height) {
    const radius = 0.14;
    const fold =
      1 - 1.3 * progress + 0.1 * (1 - v) * Math.sin(Math.PI * progress);
    const distance = Math.max(0, u - fold),
      theta = Math.min(Math.PI, distance / radius);
    const x =
      u <= fold
        ? u
        : fold +
          radius * Math.sin(theta) -
          Math.max(0, distance - Math.PI * radius);
    const z = radius * (1 - Math.cos(theta)),
      perspective = 1 / (1 - z * 0.5);
    return {
      x: ((x - 0.5) * perspective + 0.5) * width,
      y: ((v - 0.5) * perspective + 0.5) * height,
      z,
      u: u * width,
      v: v * height,
      normal: Math.cos(theta),
    };
  }
  function triangle(ctx, texture, a, b, c, back) {
    ctx.save();
    ctx.beginPath();
    // Offset the edges, rather than moving vertices radially: radial expansion
    // leaves cracks along the long, thin triangles near the curved silhouette.
    const points = [a, b, c];
    const orientation =
      Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) || 1;
    const normals = points.map((p, i) => {
      const q = points[(i + 1) % 3],
        dx = q.x - p.x,
        dy = q.y - p.y,
        length = Math.hypot(dx, dy) || 1;
      return {
        x: (orientation * dy) / length,
        y: (-orientation * dx) / length,
      };
    });
    points.forEach((p, i) => {
      const before = normals[(i + 2) % 3],
        after = normals[i];
      const divisor = Math.max(
        0.001,
        1 + before.x * after.x + before.y * after.y,
      );
      const x = p.x + ((before.x + after.x) * 0.8) / divisor,
        y = p.y + ((before.y + after.y) * 0.8) / divisor;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.clip();
    if (back) {
      const light = Math.round(
        220 + 28 * Math.abs((a.normal + b.normal + c.normal) / 3),
      );
      ctx.fillStyle = `rgb(${light} ${light} ${Math.max(0, light - 8)})`;
      ctx.fillRect(
        -ctx.canvas.width,
        -ctx.canvas.height,
        ctx.canvas.width * 3,
        ctx.canvas.height * 3,
      );
    } else {
      const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
      if (Math.abs(det) > 1e-8) {
        const m11 =
          ((b.x - a.x) * (c.v - a.v) - (c.x - a.x) * (b.v - a.v)) / det;
        const m12 =
          ((b.y - a.y) * (c.v - a.v) - (c.y - a.y) * (b.v - a.v)) / det;
        const m21 =
          ((c.x - a.x) * (b.u - a.u) - (b.x - a.x) * (c.u - a.u)) / det;
        const m22 =
          ((c.y - a.y) * (b.u - a.u) - (b.y - a.y) * (c.u - a.u)) / det;
        ctx.transform(
          m11,
          m12,
          m21,
          m22,
          a.x - m11 * a.u - m21 * a.v,
          a.y - m12 * a.u - m22 * a.v,
        );
        ctx.drawImage(texture, 0, 0);
        ctx.fillStyle = `rgba(0,0,0,${Math.max(0, 1 - (a.normal + b.normal + c.normal) / 3) * 0.25})`;
        ctx.fillRect(0, 0, texture.width, texture.height);
      }
    }
    ctx.restore();
  }
  function render(ctx, outgoing, incoming, effect, progress) {
    const w = ctx.canvas.width,
      h = ctx.canvas.height,
      t = Math.max(0, Math.min(1, progress));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    if (!incoming || t <= 0) ctx.drawImage(outgoing, 0, 0, w, h);
    else if (t >= 1 || effect.type === 'cut')
      ctx.drawImage(incoming, 0, 0, w, h);
    else if (effect.type === 'fade') {
      ctx.drawImage(outgoing, 0, 0, w, h);
      ctx.globalAlpha = t;
      ctx.drawImage(incoming, 0, 0, w, h);
    } else if (effect.type === 'slide') {
      const p = t * t * (3 - 2 * t),
        vertical = ['up', 'down'].includes(effect.direction);
      const sign = ['left', 'up'].includes(effect.direction) ? -1 : 1;
      const dx = vertical ? 0 : sign * w,
        dy = vertical ? sign * h : 0;
      ctx.drawImage(outgoing, p * dx, p * dy, w, h);
      ctx.drawImage(incoming, (p - 1) * dx, (p - 1) * dy, w, h);
    } else {
      ctx.drawImage(incoming, 0, 0, w, h);
      const right = effect.direction === 'right';
      if (right) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      const p = t * t * (3 - 2 * t),
        foldX = (1 - 1.3 * p) * w;
      const shadow = ctx.createLinearGradient(
        foldX - w * 0.08,
        0,
        foldX + w * 0.3,
        0,
      );
      shadow.addColorStop(0, 'transparent');
      shadow.addColorStop(0.4, 'rgba(0,0,0,.32)');
      shadow.addColorStop(1, 'transparent');
      ctx.fillStyle = shadow;
      ctx.fillRect(foldX - w * 0.08, 0, w * 0.38, h);
      const triangles = [],
        nx = Math.max(48, Math.min(128, Math.ceil(w / 12))),
        ny = 12;
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const a = vertex(x / nx, y / ny, p, w, h),
            b = vertex((x + 1) / nx, y / ny, p, w, h);
          const c = vertex((x + 1) / nx, (y + 1) / ny, p, w, h),
            d = vertex(x / nx, (y + 1) / ny, p, w, h);
          if (right)
            [a, b, c, d].forEach((v) => {
              v.u = w - v.u;
            });
          triangles.push([a, b, c], [a, c, d]);
        }
      triangles.sort(
        (a, b) =>
          a.reduce((s, p) => s + p.z, 0) - b.reduce((s, p) => s + p.z, 0),
      );
      for (const tri of triangles)
        triangle(
          ctx,
          outgoing,
          ...tri,
          tri.reduce((s, p) => s + p.normal, 0) < 0,
        );
    }
    ctx.restore();
  }
  return { render, vertex };
});
