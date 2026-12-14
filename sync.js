(function () {
  'use strict';
  const prefix = 'window.ROTATION_DATA = ';
  const urls = [
    'https://johnross8167.github.io/etf-rotation-live/data/quotes.js',
    'https://raw.githubusercontent.com/johnross8167/etf-rotation-live/main/data/quotes.js'
  ];
  const engine = typeof module !== 'undefined' ? require('./engine.js') : window.Rotation;

  function parse(text) {
    // The snapshot doubles as an offline script. Remote text is parsed only as JSON.
    const source = text.trim();
    if (!source.startsWith(prefix) || !source.endsWith(';')) throw Error('行情文件格式不正确');
    return JSON.parse(source.slice(prefix.length, -1));
  }

  function validate(candidate, current, now = Date.now()) {
    if (!candidate || !Array.isArray(candidate.rows) || candidate.rows.length > 30000 ||
        typeof candidate.source !== 'string' || typeof candidate.updated !== 'string' ||
        !Number.isFinite(Date.parse(candidate.updated)) || Date.parse(candidate.updated) > now + 600000) {
      throw Error('行情快照信息异常');
    }
    const rows = engine.validateRows(candidate.rows);
    if (rows[0][0] !== '2013-01-04' || rows.length < 3386 ||
        Date.parse(rows.at(-1)[0] + 'T15:00:00+08:00') > now) throw Error('行情日期范围异常');
    const byDay = new Map();
    for (const row of rows) {
      const previous = rows[byDay.size - 1];
      const weekday = new Date(row[0]).getUTCDay();
      if (row.length !== 5 || weekday === 0 || weekday === 6 ||
          (previous && Date.parse(row[0]) - Date.parse(previous[0]) > 14 * 86400000)) {
        throw Error('交易日不连续');
      }
      if (previous && row.slice(1).some((v, i) =>
        v != null && previous[i + 1] != null && Math.abs(v / previous[i + 1] - 1) > 0.25)) {
        throw Error('行情变动异常');
      }
      byDay.set(row[0], row);
    }
    if (!byDay.get('2019-01-18')?.[4] || !byDay.get('2026-12-14')?.[3]) throw Error('缺少 ETF 历史');
    for (const row of current?.rows || []) {
      const fresh = byDay.get(row[0]);
      if (!fresh || (row[3] && !fresh[3]) || (row[4] && !fresh[4])) {
        throw Error('远端行情未覆盖当前数据');
      }
    }
    if (current && rows.at(-1)[0] === current.rows.at(-1)[0] &&
        Date.parse(candidate.updated) < Date.parse(current.updated)) {
      throw Error('远端行情版本较旧');
    }
    return {source:candidate.source, updated:candidate.updated, rows};
  }

  async function download(current, request = fetch) {
    let reason;
    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const response = await request(url + '?v=' + Date.now(), {
          cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal
        });
        if (!response.ok) throw Error('HTTP ' + response.status);
        const body = await response.text();
        if (body.length > 3000000) throw Error('行情文件过大');
        return validate(parse(body), current);
      } catch (err) {
        reason = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw reason;
  }

  const api = {parse, validate, download};
  if (typeof module !== 'undefined') module.exports = api;
  else window.QuoteSync = api;
})();
