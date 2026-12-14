(function () {
  'use strict';

  const defaults = { low: 0.19, high: 0.34, days: 60, feeBps: 3, initial: 'div', basis: 'index' };
  const positive = n => Number.isFinite(n) && n > 0;
  const fail = message => { throw new Error(message); };

  function signal(ratio, low = defaults.low, high = defaults.high) {
    if (!positive(low) || !positive(high) || low >= high) fail('阈值应满足 0 < 下限 < 上限');
    if (!positive(ratio)) fail('比值必须为正数');
    // A decimal boundary such as 2048.2 / 10780 can land one binary rounding step below 0.19.
    if (low - ratio > Number.EPSILON * low) return 'cyb';
    if (ratio - high > Number.EPSILON * high) return 'div';
    return 'hold';
  }

  function checkDate(value, label) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
      fail(label + '须为有效日期，格式 YYYY-MM-DD');
    }
  }

  function validateRows(rows) {
    if (!Array.isArray(rows) || !rows.length) fail('缺少行情数据');
    return rows.map((row, i) => {
      const label = '第 ' + (i + 1) + ' 条行情';
      if (!Array.isArray(row) || ![3, 5].includes(row.length)) fail(label + '须有 3 或 5 列');
      const [date, cyb, div, etfCyb, etfDiv] = row;
      checkDate(date, label + '的日期');
      if (i && date <= rows[i - 1][0]) fail('日期重复或未升序排列，检查 ' + date);
      if (!positive(cyb) || !positive(div)) fail(date + ' 的指数点位须为正数');
      if ((etfCyb != null && !positive(etfCyb)) || (etfDiv != null && !positive(etfDiv))) {
        fail(date + ' 的 ETF 复权价格须为正数或留空');
      }
      return row.length === 3 ? [date, cyb, div] : [date, cyb, div, etfCyb ?? null, etfDiv ?? null];
    });
  }

  function parseCSV(text) {
    if (typeof text !== 'string') fail('请导入 CSV 文本');
    const headers = [
      ['date', '日期', '交易日期'], ['cyb', '399006', '创业板指', '创业板指数', '创业板'],
      ['div', 'h30269', '红利低波', '红利低波指数', '中证红利低波动指数'],
      ['etfcyb', '159915', '创业板etf'], ['etfdiv', '512890', '红利低波etf']
    ];
    const lines = text.trim().split(/\r\n?|\n/).filter(line => line.trim());
    const fields = lines.map(line => line.split(',').map(field => field.trim().replace(/^"([^"]*)"$/, '$1').trim()));
    const width = fields[0].length;
    if (![3, 5].includes(width)) fail('CSV 须有 3 或 5 列，用英文逗号分隔');
    if (headers[0].includes(fields[0][0].toLowerCase())) {
      if (!fields.shift().every((name, i) => headers[i].includes(name.toLowerCase()))) {
        fail('请按 date,399006,H30269 或 date,399006,H30269,159915,512890 顺序排列列名');
      }
    }
    const rows = fields.map(([date, ...numbers], i) => {
      if (numbers.length !== width - 1) fail('第 ' + (i + 1) + ' 条行情列数不一致');
      return [date, ...numbers.map(value => {
        if (!value) return null;
        if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) fail('第 ' + (i + 1) + ' 条行情含无效数字');
        return Number(value);
      })];
    });
    rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    return validateRows(rows);
  }

  function sample(rows, config) {
    const { low, high, initial, basis, days, feeBps, start, end } = config;
    signal(1, low, high);
    if (!Number.isSafeInteger(days) || days < 1) fail('切换天数须为正整数');
    if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps >= 10000) fail('单边费率须在 0 至 10000 基点之间，不含 10000');
    if (!['cyb', 'div', 'cash'].includes(initial)) fail('初始持仓无效');
    if (!['index', 'etf'].includes(basis)) fail('收益口径无效');
    if (start != null && start !== '') checkDate(start, '开始日');
    if (end != null && end !== '') checkDate(end, '结束日');
    if (start && end && start > end) fail('开始日应不晚于结束日');
    const selected = validateRows(rows).filter(([date]) => (!start || start <= date) && (!end || date <= end));
    if (!selected.length) fail('所选日期内没有行情');
    if (basis === 'index') return { data: selected, skippedDates: [] };
    // Suspensions are not executable sessions. Never forward-fill a missing quote.
    const hasPair = row => row[3] != null && row[4] != null;
    const data = selected.filter(hasPair);
    if (!data.length) fail('所选日期内缺少两只 ETF 的共同复权行情');
    const skippedDates = selected
      .filter(row => !hasPair(row) && row[0] > data[0][0] && row[0] < data[data.length - 1][0])
      .map(row => row[0]);
    return { data, skippedDates };
  }

  function stats(series, key) {
    let peak = 1;
    let maxDrawdown = 0;
    for (const row of series) {
      peak = Math.max(peak, row[key]);
      maxDrawdown = Math.min(maxDrawdown, row[key] / peak - 1);
    }
    const last = series[series.length - 1];
    const elapsed = (Date.parse(last.date) - Date.parse(series[0].date)) / 86400000;
    const annual = elapsed ? Math.expm1(Math.log(last[key]) * 365.25 / elapsed) : null;
    return { total: last[key] - 1, cagr: Number.isFinite(annual) ? annual : null, maxDrawdown };
  }

  function backtest(rows, options = {}) {
    const config = { ...defaults, ...options };
    const { data, skippedDates } = sample(rows, config);
    const { low, high, initial, basis, days, feeBps } = config;
    const price = basis === 'index' ? 1 : 3;
    const rate = feeBps / 10000;
    const series = [];
    const events = [];
    // Units are denominated in each benchmark rebased to 1 on the first close.
    const units = { cash: 0, cyb: 0, div: 0 };
    units[initial] = 1;
    let target = initial;
    let plan = null;
    let switches = 0;
    let fees = 0;
    let turnover = 0;

    for (const row of data) {
      const [date, cyb, div] = row;
      const prices = { cyb: row[price] / data[0][price], div: row[price + 1] / data[0][price + 1] };
      // Today's execution was scheduled at an earlier close. Today's signal comes later.
      if (plan) {
        if (!plan.done) {
          plan.startDate = date;
          plan.status = 'active';
          switches++;
        }
        const remaining = days - plan.done;
        const source = target === 'cyb' ? 'div' : 'cyb';
        // Equal original units, not equal portfolio weights. On reversal, include any unspent cash.
        const sellUnits = units[source] / remaining;
        const cash = units.cash / remaining;
        const sold = sellUnits * prices[source];
        const bought = (cash + sold * (1 - rate)) / (1 + rate);
        units[source] -= sellUnits;
        units.cash -= cash;
        units[target] += bought / prices[target];
        turnover += sold + bought;
        fees += (sold + bought) * rate;
        if (++plan.done === days) {
          plan.status = 'completed';
          plan.endDate = date;
          plan = null;
        }
      }

      const ratio = cyb / div;
      const side = signal(ratio, low, high);
      if (side !== 'hold' && side !== target && !(target === 'cash' && side === 'div')) {
        if (plan) {
          plan.status = 'cancelled';
          plan.endDate = date;
        }
        plan = { date, ratio, from: target, to: side, startDate: null, endDate: null, done: 0, days, status: 'pending' };
        events.push(plan);
        target = side;
      }

      const cybValue = units.cyb * prices.cyb;
      const divValue = units.div * prices.div;
      const nav = cybValue + divValue + units.cash;
      if (![nav, prices.cyb, prices.div].every(positive)) fail(date + ' 净值超出计算范围，请检查数据');
      series.push({
        date, cyb, div, ratio, signal: side, target, progress: plan ? plan.done / days : 1,
        nav, cybNav: prices.cyb, divNav: prices.div,
        cybWeight: cybValue / nav, divWeight: divValue / nav, cashWeight: units.cash / nav
      });
    }
    return {
      series, events, switches, fees, turnover, config, skippedDates,
      stats: stats(series, 'nav'), cybStats: stats(series, 'cybNav'), divStats: stats(series, 'divNav')
    };
  }

  const api = { signal, validateRows, parseCSV, backtest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.Rotation = api;
})();
