(function () {
  'use strict';

  const active = new WeakMap();
  let sequence = 0;
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));

  function add(parent, name, attributes, text) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text !== undefined) element.textContent = text;
    parent.appendChild(element);
    return element;
  }

  // Select round grid values without rounding data coordinates or padding to a full extra step.
  function scale(series, keys, bounds, height) {
    let min = Math.min(...bounds);
    let max = Math.max(...bounds);
    for (const row of series) {
      for (const key of keys) {
        min = Math.min(min, row[key]);
        max = Math.max(max, row[key]);
      }
    }
    const range = Math.max(max - min, max * 0.015, 1e-8);
    const pad = 0.07 * range + (range - (max - min)) / 2;
    const bottom = Math.max(0, min - pad);
    const top = max + pad;
    const rough = (top - bottom) / (height < 250 ? 4 : 5);
    const unit = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].reduce((a, b) => Math.abs(a - rough / unit) < Math.abs(b - rough / unit) ? a : b) * unit;
    const digits = clamp(Math.ceil(-Math.log10(step)) + (step / unit === 2.5 ? 1 : 0), bounds.length ? 2 : 0, 8);
    const ticks = [];
    for (let i = Math.ceil(bottom / step); i <= Math.floor(top / step); i++) ticks.push(i * step);
    return { bottom, top, ticks, digits };
  }

  function dateTicks(series, width) {
    const last = series.length - 1;
    if (!last) return [[0, series[0].date]];
    const count = clamp(Math.floor(width / 86) + 1, 2, Math.min(last + 1, 10));
    const spanDays = (Date.parse(series[last].date) - Date.parse(series[0].date)) / 86400000;
    const ticks = [];
    for (let i = 0; i < count; i++) {
      const index = Math.round(last * i / (count - 1));
      const { date } = series[index];
      const label = spanDays / (count - 1) >= 42 ? date.slice(0, 7) : date.slice(5);
      if (ticks.length && ticks[ticks.length - 1][1] === label) ticks.pop();
      ticks.push([index, label]);
    }
    return ticks;
  }

  function draw(element, series, { mode = 'ratio', low = 0.19, high = 0.34, dark = false } = {}) {
    active.get(element)?.disconnect();
    element.replaceChildren();
    if (!series.length) {
      element.textContent = '所选区间内暂无行情';
      return;
    }
    const ratio = mode === 'ratio';
    const blue = dark ? '#7896ff' : '#365cf5';
    const orange = dark ? '#f5a858' : '#ef9231';
    const green = dark ? '#35c9a9' : '#0da684';
    const ink = dark ? '#a6b5cb' : '#79879f';
    const grid = dark ? '#334158' : '#dfe5ef';
    const card = dark ? '#182132' : '#fff';
    const bounds = ratio ? [low, high] : [];
    const keys = ratio ? ['ratio'] : ['nav', 'cybNav', 'divNav'];
    const fields = ratio ? [['ratio', '指数比值', blue], ['cyb', '创业板指', orange], ['div', '红利低波', green]]
      : [['nav', '策略净值', blue], ['cybNav', '创业板', orange], ['divNav', '红利低波', green]];
    const last = series.length - 1;
    const gradientId = 'rotation-fill-' + (++sequence);
    const svg = add(element, 'svg', {
      width: '100%', height: '100%', role: 'slider', tabindex: 0,
      'aria-label': (ratio ? '指数比值' : '策略净值') + '走势图，按左右方向键查看交易日数据',
      'aria-valuemin': 1, 'aria-valuemax': last + 1, 'aria-valuenow': last + 1,
      'font-size': 11, 'font-family': 'inherit', fill: ink
    });
    Object.assign(svg.style, { display: 'block', width: '100%', height: '100%', touchAction: 'pan-y', cursor: 'crosshair', userSelect: 'none', fontVariantNumeric: 'tabular-nums' });
    let current = last;
    let previousSize = '';

    function render() {
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (!w || !h || previousSize === w + 'x' + h) return;
      previousSize = w + 'x' + h;
      svg.replaceChildren();
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);

      const { ticks, digits, bottom, top } = scale(series, keys, bounds, h);
      const boundLabel = n => n === Number(n.toFixed(2)) ? n.toFixed(2) : String(Number(n.toFixed(6)));
      const pillWidth = ratio ? Math.max(42, ...bounds.map(n => boundLabel(n).length * 7 + 14)) : 0;
      const left = Math.max(33, ...ticks.map(n => n.toFixed(digits).length * 6.7 + 11));
      const right = Math.max(left + 1, w - (ratio ? pillWidth + 10 : 10));
      const y0 = 10;
      const y1 = Math.max(y0 + 1, h - 29);
      const x = i => last ? left + (right - left) * i / last : (left + right) / 2;
      const y = n => y1 - (n - bottom) / (top - bottom) * (y1 - y0);
      const label = (parent, xx, yy, text, options) => add(parent, 'text',
        { x: xx, y: yy, 'dominant-baseline': 'central', ...options }, text);
      const line = (parent, x1, y1, x2, y2, stroke, dash) =>
        add(parent, 'line', { x1, y1, x2, y2, stroke, 'stroke-dasharray': dash });

      for (const tick of ticks) {
        const yy = y(tick);
        if (bounds.every(b => Math.abs(y(b) - yy) > 4)) line(svg, left, yy, right, yy, grid, '3 4');
        label(svg, left - 10, yy, tick.toFixed(digits), { 'text-anchor': 'end' });
      }
      for (const [i, text] of dateTicks(series, right - left)) {
        const half = text.length * 3.6;
        label(svg, clamp(x(i), half, w - half), h - 9, text, { 'text-anchor': 'middle' });
      }
      if (ratio) {
        const gradient = add(add(svg, 'defs', {}), 'linearGradient', { id: gradientId, x1: 0, y1: 0, x2: 0, y2: 1 });
        add(gradient, 'stop', { offset: '0%', 'stop-color': blue, 'stop-opacity': 0.13 });
        add(gradient, 'stop', { offset: '100%', 'stop-color': blue, 'stop-opacity': 0.006 });
        const middle = clamp((y(high) + y(low)) / 2, 23, y1 - 11);
        for (const [n, color, yy] of [[high, green, Math.min(middle - 12, y(high))], [low, orange, Math.max(middle + 12, y(low))]]) {
          line(svg, left, y(n), right + 5, y(n), color, '5 5').setAttribute('stroke-width', '1.2');
          const center = clamp(yy, 11, y1 + 1);
          add(svg, 'rect', { x: right + 7, y: center - 10, width: pillWidth, height: 20, rx: 5, fill: color, 'fill-opacity': dark ? 0.17 : 0.12 });
          label(svg, right + 7 + pillWidth / 2, center, boundLabel(n), {
            'text-anchor': 'middle', fill: dark ? color : n === high ? '#07896e' : '#bd6916', 'font-weight': 650
          });
        }
      }

      for (let k = keys.length - 1; k >= 0; k--) {
        const key = keys[k];
        const path = series.map((row, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ',' + y(row[key]).toFixed(2)).join('');
        if (ratio && last) add(svg, 'path', { d: path + 'L' + right + ',' + y1 + 'H' + left + 'Z', fill: 'url(#' + gradientId + ')' });
        add(svg, 'path', { d: path, fill: 'none', stroke: fields[k][2], 'stroke-width': k ? 1.45 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      }
      const endPoint = { cx: x(last), cy: y(series[last][keys[0]]), fill: blue };
      add(svg, 'circle', { ...endPoint, r: 9, 'fill-opacity': 0.14 });
      add(svg, 'circle', { ...endPoint, r: 4.6, stroke: card, 'stroke-width': 2 });

      const overlay = add(svg, 'g', { visibility: 'hidden', 'pointer-events': 'none' });
      const guideColor = dark ? '#8193ae' : '#95a3ba';
      const vertical = line(overlay, 0, y0, 0, y1, guideColor, '3 3');
      const horizontal = line(overlay, left, 0, right, 0, guideColor, '3 3');
      const dots = keys.map((_, i) => add(overlay, 'circle', { r: 4, fill: fields[i][2], stroke: card, 'stroke-width': 1.6 }));
      const panel = add(overlay, 'g', { fill: dark ? '#f2f6ff' : '#233149', 'font-size': 12 });
      const boxWidth = Math.min(164, w - 6);
      const boxHeight = 107;
      add(panel, 'rect', { rx: 8, width: boxWidth, height: boxHeight, fill: dark ? '#22304a' : '#fff',
        'fill-opacity': 0.98, stroke: grid, style: 'filter:drop-shadow(0 3px 5px #0b194217)' });
      const date = label(panel, 13, 17, '', { 'font-weight': 650 });
      const values = fields.map(([, name, color], i) => {
        const yy = 42 + i * 24;
        add(panel, 'circle', { cx: 15, cy: yy, r: 3.5, fill: color });
        label(panel, 25, yy, name, { fill: ink });
        return label(panel, boxWidth - 12, yy, '', { 'text-anchor': 'end', 'font-weight': 600 });
      });

      function show(index) {
        current = clamp(index, 0, last);
        const row = series[current];
        const xx = x(current);
        const yy = y(row[keys[0]]);
        vertical.setAttribute('transform', 'translate(' + xx + ',0)');
        horizontal.setAttribute('transform', 'translate(0,' + yy + ')');
        dots.forEach((dot, i) => {
          dot.setAttribute('cx', xx);
          dot.setAttribute('cy', y(row[keys[i]]));
        });
        date.textContent = row.date;
        const summary = fields.map(([key, name], i) => {
          const n = row[key];
          values[i].textContent = Number.isFinite(n) ? n.toFixed(ratio && i ? 2 : 4) : '—';
          return name + ' ' + values[i].textContent;
        });
        const bx = xx + boxWidth + 18 <= w ? xx + 15 : xx - boxWidth - 15;
        const by = clamp(yy - boxHeight / 2, 4, h - boxHeight - 4);
        panel.setAttribute('transform', 'translate(' + clamp(bx, 3, w - boxWidth - 3) + ',' + by + ')');
        svg.setAttribute('aria-valuenow', current + 1);
        svg.setAttribute('aria-valuetext', [row.date, ...summary].join('，'));
        overlay.setAttribute('visibility', 'visible');
      }
      const hide = () => overlay.setAttribute('visibility', 'hidden');
      svg.onpointerdown = svg.onpointermove = event => {
        const rect = svg.getBoundingClientRect();
        const xx = (event.clientX - rect.left) * w / rect.width;
        show(Math.round(last * (xx - left) / (right - left)));
      };
      svg.onpointerleave = event => { if (event.pointerType !== 'touch') hide(); };
      svg.onpointercancel = svg.onblur = hide;
      svg.onfocus = () => show(current);
      svg.onkeydown = event => {
        const moves = { ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1,
          ArrowUp: current + 1, Home: 0, End: last, PageDown: current - 20, PageUp: current + 20 };
        if (event.key === 'Escape') hide();
        if (!Object.hasOwn(moves, event.key)) return;
        event.preventDefault();
        show(moves[event.key]);
      };
      show(current);
      if (document.activeElement !== svg) hide();
    }

    const observer = new ResizeObserver(render);
    observer.observe(element);
    active.set(element, observer);
    render();
  }

  window.RotationCharts = { draw };
})();
