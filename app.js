(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const icons = {
    database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"/>',
    sliders:'<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
    moon:'<path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19"/>',
    calculator:'<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M9 7h6M9 12h.1M12 12h.1M15 12h.1M9 16h.1M12 16h.1M15 16h.1"/>',
    arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M7 3v4m10-4v4"/>',
    download:'<path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    ratio:'<path d="m5 19 14-14"/><circle cx="7" cy="7" r="2.7"/><circle cx="17" cy="17" r="2.7"/>',
    trend:'<path d="m3 17 6-6 4 4 8-10m-6 0h6v6"/>',
    shield:'<path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5Z"/><path d="m9 12 2 2 4-4"/>',
    upRight:'<path d="M5 19 19 5M6 5h13v13"/>',
    downRight:'<path d="m5 5 14 14M6 19h13V6"/>'
  };
  function icon(name) {
    return `<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg></i>`;
  }
  const presets = [
    {name:'标准', low:0.19, high:0.34, days:60},
    {name:'进取', low:0.18, high:0.36, days:28},
    {name:'激进', low:0.17, high:0.37, days:1}
  ];
  const defaults = {low:0.19, high:0.34, days:60, feeBps:3, initial:'div'};
  const assets = {cyb:'创业板', div:'红利低波', cash:'空仓'};
  const etf = {cyb:'159915', div:'512890'};
  const colors = {cyb:'var(--orange)', div:'var(--teal)', cash:'var(--dim)'};
  const pct = (v, signed=false) => v == null ? '—' : (signed && v>0 ? '+' : '') + (100*v).toFixed(2)+'%';
  const num = n => n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const ratioText = n => n.toFixed(4);
  const zone = {cyb:'转向创业板',div:'转向红利低波',hold:'维持持仓'};
  const fmt = n => Number.isInteger(n*100) ? n.toFixed(2) : String(n);
  const findPreset = c => presets.findIndex(p => p.low===c.low && p.high===c.high && p.days===c.days);
  let rows, config, full, test, imported=false, dark=false, years=3, basis='index', dates={}, table='performance';

  function saved(key, fallback) {
    try {return JSON.parse(localStorage.getItem('rotation:'+key)) ?? fallback;} catch {return fallback;}
  }
  function save(key, value) {
    try {localStorage.setItem('rotation:'+key,JSON.stringify(value));} catch { /* Allow private browsing. */ }
  }
  function select(container, attribute, value) {
    for (const button of $(container).querySelectorAll('button')) {
      const active = button.dataset[attribute] === String(value);
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    }
  }
  function spark(data, color, id) {
    if (data.length < 2) return '';
    const min=Math.min(...data), max=Math.max(...data);
    const path = data.map((n,i) => (i?'L':'M')+(i*150/(data.length-1)).toFixed(1)+' '+(max===min?32:55-(n-min)*49/(max-min)).toFixed(1)).join(' ');
    return `<svg class="spark" viewBox="0 0 150 68" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="s${id}" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity=".23"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/>
      </linearGradient></defs>
      <path d="${path} L150 68 H0 Z" fill="url(#s${id})"/>
      <path d="${path}" stroke="${color}" stroke-width="1.9" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </svg>`;
  }
  function markets() {
    const last=full.series.at(-1);
    $('asof').textContent=last.date;
    const stale = Date.now()-Date.parse(last.date+'T15:00:00+08:00')>4*86400000;
    $('sourceLabel').textContent=imported?'导入数据':stale?'历史快照':'收盘数据';
    $('asof').parentNode.classList.toggle('stale',stale || imported);
    const specs=[
      ['ratio','指数比值','399006 / H30269','ratio','var(--blue)'],
      ['cyb','创业板指','399006','trend',colors.cyb],
      ['div','红利低波','H30269','shield',colors.div]
    ];
    $('quotes').innerHTML=specs.map(([key,title,code,ico,color])=>{
      const data=full.series.slice(-46).map(r=>r[key]);
      const change=data.length>1?last[key]/data.at(-2)-1:null;
      const direction=change>0?'gain':change<0?'loss':'';
      return `<article class="card market" style="--accent:${color}">
        <h2>${icon(ico)}${title}<small>${code}</small></h2>
        <strong>${key==='ratio'?ratioText(last[key]):num(last[key])}</strong>
        <div class="change"><b class="${direction}">${change?icon(change>0?'upRight':'downRight'):''}${pct(change,true)}</b><span>较前日</span></div>
        ${spark(data,color,key)}</article>`;
    }).join('');
  }

  function gauge(value) {
    const {low,high}=config;
    // The middle sector covers the full neutral interval. The two wings cover half that span each.
    const wing=Math.min(low,(high-low)/2);
    const pos=value<low?0.25-0.25*(low-value)/wing:value>high?0.75+0.5*(value-high)/(high-low):0.25+0.5*(value-low)/(high-low);
    const angle=Math.PI*Math.min(1,Math.max(0,pos));
    function xy(t,r=103){return [140-r*Math.cos(Math.PI*t),128-r*Math.sin(Math.PI*t)];}
    const segments=[[0,.243,'var(--orange)'],[.257,.743,'var(--blue)'],[.757,1,'var(--teal)']];
    const arcs=segments.map(([a,b,c])=>`<path d="M${xy(a)} A103 103 0 0 1 ${xy(b)}" stroke="${c}" stroke-width="16" fill="none"/>`);
    const labels=[low,high].map((v,i)=>{
      const [x,y]=xy(i ? 0.75 : 0.25,129);
      return `<text x="${x}" y="${y+4}" font-size="12.5" text-anchor="middle" font-weight="600" fill="var(--text)">${fmt(v)}</text>`;
    });
    const ticks=Array.from({length:25},(_,i)=>`<path d="M${xy(i/24,88)} L${xy(i/24,i%6?84:80)}" stroke="var(--dim)" opacity=".55" stroke-width="1.2"/>`);
    $('gauge').innerHTML=`<svg viewBox="0 0 280 147" role="img" aria-label="比值 ${ratioText(value)}，阈值 ${low} 和 ${high}">
      ${arcs.join('')}${ticks.join('')}${labels.join('')}
      <g transform="translate(140 128) rotate(${angle*180/Math.PI})" fill="var(--ink)">
        <path d="M-93 0 -1 -5 0 5Z"/><circle r="8"/><circle r="3" fill="var(--panel)"/>
      </g></svg>`;
  }
  function signalPanel() {
    const last=full.series.at(-1), event=full.events.at(-1);
    gauge(last.ratio);
    const pending=last.progress<1;
    const heading=pending?(event.done?'分批切换中':'待切换'):(last.target==='cash'?'空仓等待':'维持持仓');
    const detail=pending?`${zone[last.target]} · 已完成 ${event.done} / ${event.days} 份`:
      last.signal==='hold'?'比值处于上下阈值之间':last.target==='cash'?'等待比值首次跌破下阈值':'当前持仓与信号方向一致';
    $('signal').innerHTML=`<strong>${heading}</strong><p>${detail}</p>`;
    $('presetBadge').textContent=(presets[findPreset(config)]?.name||'自定义')+' · '+config.days+' 日';
    const target=last.target;
    $('position').innerHTML=pending ? ['cyb','div','cash'].filter(k=>last[k+'Weight']>0).map(k=>(k==='cash'?'现金':assets[k])+' '+(last[k+'Weight']*100).toFixed(1)+'%').join(' / ') :
      `<em style="background:${colors[target]}"></em>${assets[target]}${etf[target]?' ETF<small>'+etf[target]+'</small>':''}`;
    const up=target==='cyb', threshold=up?config.high:config.low;
    $('distanceLabel').textContent=`距${up?'上':'下'}阈值 ${fmt(threshold)}`;
    $('distance').textContent=pct(threshold/last.ratio-1,true);
    $('ratioLegend').innerHTML=`<span>指数比值</span><span class="orange">下阈值 ${fmt(config.low)}</span><span class="teal">上阈值 ${fmt(config.high)}</span>`;
    $('rules').innerHTML=`<div><strong>比值 &lt; ${fmt(config.low)}</strong>转向创业板 ETF 159915</div>
      <div><strong>${fmt(config.low)} ≤ 比值 ≤ ${fmt(config.high)}</strong>沿用已有持仓或计划</div>
      <div><strong>比值 &gt; ${fmt(config.high)}</strong>转向红利低波 ETF 512890</div>`;
  }
  function ratioChart() {
    const since = new Date(full.series.at(-1).date);
    since.setUTCFullYear(since.getUTCFullYear()-years);
    const cutoff=since.toISOString().slice(0,10);
    const series=years?full.series.filter(r=>r.date>=cutoff):full.series;
    select('period','years',years);
    RotationCharts.draw($('ratioChart'),series,{...config,dark,mode:'ratio'});
  }
  function renderTable() {
    const stats = s=>[pct(s.total,true),pct(s.cagr),pct(s.maxDrawdown)];
    let head,lines,note,selected=-1;
    switch(table) {
      case 'performance':
        head=['持有方式','累计收益','年化收益','最大回撤','期末净值'];
        lines=[['轮动策略',test.stats,'nav'],['持有创业板',test.cybStats,'cybNav'],['持有红利低波',test.divStats,'divNav']].map(([name,s,key])=>[name,...stats(s),test.series.at(-1)[key].toFixed(4)]);
        selected=0;
        note='基准与策略从同一日的净值 1 开始。初始持仓视为已持有，基准全程不换仓。';
        break;
      case 'events': {
        head=['信号日','触发比值','目标变更','首笔成交','结束日期','已执行','状态'];
        const statuses={pending:'待成交',active:'执行中',completed:'已完成',cancelled:'反向中止'};
        lines=[...test.events].reverse().map(e=>[e.date,ratioText(e.ratio),assets[e.from]+' → '+assets[e.to],e.startDate||'—',e.endDate||'—',e.done+' / '+e.days,statuses[e.status]]);
        note='按信号日倒序。首次成交才计入切换次数，未成交的计划不计入。';
        break;
      }
      case 'presets': {
        head=['参数组','下限 / 上限','分批天数','累计收益','年化收益','最大回撤','切换次数'];
        const configs=presets.slice();
        selected=findPreset(config);
        if(selected<0) selected=configs.push({...config,name:'自定义'})-1;
        lines=configs.map(p=>{
          const trial=Rotation.backtest(rows,{...test.config,...p});
          return [p.name,fmt(p.low)+' / '+fmt(p.high),p.days,...stats(trial.stats),trial.switches];
        });
        note='除阈值和切换天数外，区间、费用、收益口径与起始持仓均相同。这里的历史最优结果不代表未来最优参数。';
        break;
      }
    }
    select('tableTabs','table',table);
    $('results').innerHTML='<thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+
      (lines.length?lines.map((line,i)=>`<tr class="${i===selected?'selected':''}">`+line.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="7">区间内未触发切换</td></tr>')+'</tbody>';
    $('tableNote').textContent=note;
  }
  function history() {
    const {stats,series,switches,skippedDates}=test;
    select('basis','basis',basis);
    $('range').textContent=series[0].date+' 至 '+series.at(-1).date;
    $('metrics').innerHTML=[['年化收益',pct(stats.cagr)],['累计收益',pct(stats.total,true)],['最大回撤',pct(stats.maxDrawdown)],['切换次数',switches+'<small>次</small>']]
      .map(([label,value])=>`<div>${label}<strong>${value}</strong></div>`).join('');
    RotationCharts.draw($('navChart'),series,{mode:'nav',dark});
    const missing=skippedDates.length?' 区间内跳过 '+skippedDates.length+' 个无共同报价日（'+skippedDates.slice(0,4).join('、')+(skippedDates.length>4?' 等':'')+'）。':'';
    const hint=basis==='index'?'价格指数不含分红。'+(series[0].date<'2013-12-19'?'包含红利低波发布前的回溯数据。':''):'采用两只 ETF 共同报价日的复权价格，信号仍取指数比值。';
    const cutoff=basis==='etf' && series.at(-1).date < (dates.end || rows.at(-1)[0])
      ? ' ETF 共同报价仅覆盖至 '+series.at(-1).date+'，此后不推算收益。' : '';
    $('assumptions').textContent=`${series.length} 个交易日 · 初始${assets[config.initial]} · 单边费率万分之${config.feeBps} · 次日收盘起分 ${config.days} 日切换。${hint}${missing}`;
    $('assumptions').textContent+=cutoff;
    renderTable();
  }
  function render() {
    markets(); signalPanel(); ratioChart(); history();
    $('basis').querySelector('[data-basis="etf"]').disabled=!rows.some(r=>r[3] && r[4]);
    $('fatal').hidden=true;
  }
  function apply(data,params,userData=false) {
    const result=Rotation.backtest(data,params);
    rows=data; config=params; imported=userData;
    $('refreshQuotes').disabled = syncing || imported;
    $('refreshQuotes').title = imported ? '恢复收盘行情后可联网同步' : '同步最新发布的收盘行情';
    showRefresh('');
    full=result; test=full; dates={}; basis='index';
    render();
  }
  let officialSnapshot = window.ROTATION_DATA;
  let syncing = false;

  function showRefresh(message, failed = false) {
    const status = $('refreshStatus');
    status.hidden = !message;
    status.textContent = message;
    status.classList.toggle('syncFailed', failed);
  }

  async function refreshQuotes(manual = false) {
    if (syncing || imported) return;
    syncing = true;
    $('refreshQuotes').disabled = true;
    $('refreshQuotes').setAttribute('aria-busy', 'true');
    if (manual) showRefresh('正在检查已发布的收盘行情…');
    try {
      const next = await QuoteSync.download(officialSnapshot);
      if (imported) return;
      const same = officialSnapshot && next.updated === officialSnapshot.updated
        && next.rows.at(-1)[0] === officialSnapshot.rows.at(-1)[0];
      if (!same || !rows) {
        const updatedFull = Rotation.backtest(next.rows, config);
        const updatedTest = Rotation.backtest(next.rows, {...config, basis, ...dates});
        officialSnapshot = next;
        rows = next.rows;
        full = updatedFull;
        test = updatedTest;
        render();
        if ($('data').open) displayCoverage();
      }
      const indexDate = next.rows.at(-1)[0];
      const fundDate = next.rows.findLast(row => row[3] && row[4])?.[0];
      if (manual) showRefresh((same ? '已同步最新发布的行情' : '行情已更新') + '，指数截至 '
        + indexDate + (fundDate && fundDate < indexDate ? '，ETF 截至 ' + fundDate : '') + '。');
    } catch {
      if (manual && !imported) showRefresh('暂时无法同步行情，当前数据仍可使用。', true);
    } finally {
      syncing = false;
      $('refreshQuotes').disabled = imported;
      $('refreshQuotes').removeAttribute('aria-busy');
    }
  }

  function displayCoverage() {
    const coverage = list => list.length
      ? list[0][0] + ' 至 ' + list.at(-1)[0] + '（' + list.length + ' 日）' : '无共同报价';
    $('source').textContent = rows ? [
      imported ? '本地 CSV' : officialSnapshot.source,
      '指数 · ' + coverage(rows),
      'ETF · ' + coverage(rows.filter(row => row[3] && row[4]))
    ].join('\n') : '未载入数据，请导入 CSV。';
  }

  function setHistory(nextBasis,range) {
    const result=Rotation.backtest(rows,{...config,basis:nextBasis,...range});
    test=result; dates=range; basis=nextBasis;
    history();
  }
  function error(dialog,err) {
    const el=dialog?dialog.querySelector('.error'):$('fatal');
    el.textContent=err.message || String(err);
    el.hidden=false;
  }
  function theme(next) {
    dark=next;
    document.documentElement.classList.toggle('dark',dark);
    $('theme').innerHTML=icon(dark?'sun':'moon');
    $('theme').title=dark?'切换浅色模式':'切换深色模式';
    $('theme').setAttribute('aria-label',$('theme').title);
  }
  function download(name,records) {
    const file=new Blob(['\uFEFF'+records.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);
    link.download=name+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  }
  const fields=$('settingsForm').elements;
  const rangeFields=$('datesForm').elements;
  function loadSettings(p) {
    for(const key of Object.keys(defaults)) fields[key].value=p[key];
    select('presets','id',findPreset(p));
  }
  function currentSettings() {
    return Object.fromEntries(Object.keys(defaults).map(k=>[k,k==='initial'?fields[k].value:fields[k].valueAsNumber]));
  }
  function simulate() {
    const a=$('whatCyb').valueAsNumber,b=$('whatDiv').valueAsNumber;
    const ratio=a/b;
    const {low,high}=config;
    if(!(a>0&&b>0&&Number.isFinite(ratio)&&ratio>0)){
      $('whatResult').textContent='请输入两个有效的正数。'; return;
    }
    const signal=Rotation.signal(ratio,low,high);
    const boundary=(n)=>Number(n.toFixed(6)).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6});
    $('whatResult').innerHTML=`<div class="infobox">
      <strong>${signal==='hold'?'维持原有计划':zone[signal]} · 比值</strong><span class="big">${ratioText(ratio)}</span>
      若红利低波保持 ${num(b)} 点，创业板指<br>
      低于 <b>${boundary(low*b)}</b> 点时转向创业板<br>
      高于 <b>${boundary(high*b)}</b> 点时转向红利低波
      </div><p class="note">等于边界时不切换。显示值有舍入，按未舍入比值判断。空仓时只等待下破。以上为条件测算，不预测点位。</p>`;
  }
  function fillCalc(a,b) {
    $('whatCyb').value=a; $('whatDiv').value=b; simulate();
  }
  function loadDates(range) {
    const list=basis==='index'?rows:rows.filter(r=>r[3]&&r[4]);
    const min=list[0][0],max=list.at(-1)[0];
    for(const name of ['start','end']) {
      const field=rangeFields[name];
      field.min=min; field.max=max;
      field.value=range[name] || (name==='start'?min:max);
    }
    $('available').textContent=`可选范围 ${min} 至 ${max}。仅计算区间内的可用收盘数据，首日持仓按策略参数重新初始化。更换收益口径将重置区间。`;
  }
  function openDialog(id) {
    const dialog=$(id);
    dialog.querySelector('.error').hidden=true;
    if(id==='settings') loadSettings(config);
    if(id==='calculator') fillCalc(rows.at(-1)[1],rows.at(-1)[2]);
    if(id==='dates') loadDates(dates);
    if(id==='data') {
      $('csv').value='';
      $('restore').disabled=!imported || !officialSnapshot;
      $('sample').disabled=!rows;
      displayCoverage();
    }
    dialog.showModal();
  }
  function bind() {
    document.querySelectorAll('[data-icon]').forEach(i=>{i.outerHTML=icon(i.dataset.icon);});
    for(const dialog of document.querySelectorAll('dialog')) {
      const close=document.createElement('button');
      close.type='button'; close.className='plain icon close'; close.setAttribute('aria-label','关闭');
      close.innerHTML=icon('close'); close.onclick=()=>dialog.close();
      dialog.appendChild(close);
      dialog.insertAdjacentHTML('beforeend','<div hidden class="error" role="alert"></div>');
      dialog.addEventListener('click',e=>{
        if(e.target!==dialog) return;
        const r=dialog.getBoundingClientRect();
        if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
      });
    }
    document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{
      if(rows || b.dataset.open==='data') openDialog(b.dataset.open);
    });
    $('refreshQuotes').onclick=()=>refreshQuotes(true);
    $('theme').onclick=()=>{
      theme(!dark); save('dark',dark);
      if(rows) {ratioChart(); history();}
    };
    $('period').onclick=e=>{
      if(!e.target.dataset.years || !rows) return;
      years=Number(e.target.dataset.years); ratioChart();
    };
    $('basis').onclick=e=>{
      const b=e.target.dataset.basis;
      if(!b || !rows || basis===b) return;
      try {setHistory(b,{});} catch(err) {error(null,err);}
    };
    $('tableTabs').onclick=e=>{
      if(e.target.dataset.table && rows) {table=e.target.dataset.table; renderTable();}
    };
    $('presets').onclick=e=>{
      const p=presets[e.target.dataset.id];
      if(p) loadSettings({...currentSettings(),...p});
    };
    $('settingsForm').oninput=()=>select('presets','id',findPreset(currentSettings()));
    $('reset').onclick=()=>loadSettings(defaults);
    $('settingsForm').onsubmit=e=>{
      e.preventDefault();
      try {
        const params=currentSettings();
        const all=Rotation.backtest(rows,params);
        const trial=Rotation.backtest(rows,{...params,basis,...dates});
        config=params; full=all; test=trial; render();
        save('config',config); $('settings').close();
      } catch(err){error($('settings'),err);}
    };
    $('fullRange').onclick=()=>loadDates({});
    $('datesForm').onsubmit=e=>{
      e.preventDefault();
      try {
        setHistory(basis,{start:rangeFields.start.value,end:rangeFields.end.value});
        $('dates').close();
      } catch(err){error($('dates'),err);}
    };
    $('whatCyb').oninput=$('whatDiv').oninput=simulate;
    $('latest').onclick=()=>fillCalc(rows.at(-1)[1],rows.at(-1)[2]);
    $('example').onclick=()=>fillCalc(2301,11390);
    $('restore').onclick=()=>{
      try {apply(officialSnapshot.rows,config); $('data').close();}
      catch(err){error($('data'),err);}
    };
    $('sample').onclick=()=>{
      const width=rows.some(r=>r.length===5)?5:3;
      download('rotation-quotes',[['date','399006','H30269','159915','512890'].slice(0,width),...rows.map(r=>Array.from({length:width},(_,i)=>r[i]))]);
    };
    $('csv').onchange=async e=>{
      const file=e.target.files[0];
      if(!file) return;
      try {
        if(file.size>4*1024*1024) throw Error('请选择不超过 4 MB 的日线数据文件。');
        const data=Rotation.parseCSV(await file.text());
        if(data.length>30000) throw Error('数据超过 30000 条，请缩小日期范围。');
        if(!$('data').open || file!==e.target.files[0]) return;
        apply(data,config,true); $('data').close();
      } catch(err) {error($('data'),err); e.target.value='';}
    };
    $('export').onclick=()=>{
      if(!test) return;
      const labels=['日期','399006','H30269','比值','信号','模拟目标','切换进度','策略净值','创业板净值','红利低波净值','创业板权重','红利低波权重','现金权重','下阈值','上阈值','切换天数','单边费率bp','起始持仓','收益口径'];
      download('backtest-'+basis+'-'+test.series.at(-1).date,[labels,...test.series.map(r=>[
        r.date,r.cyb,r.div,r.ratio,zone[r.signal],assets[r.target],r.progress,r.nav,r.cybNav,r.divNav,
        r.cybWeight,r.divWeight,r.cashWeight,config.low,config.high,config.days,config.feeBps,assets[config.initial],basis
      ])]);
    };
    const links=Array.from(document.querySelectorAll('nav a'));
    const highlight=()=>{
      const bottom=window.scrollY+innerHeight>=document.documentElement.scrollHeight-2;
      const active=bottom?links.at(-1):links.filter(l=>$(l.hash.slice(1)).getBoundingClientRect().top<=125).at(-1)||links[0];
      links.forEach(l=>l.classList.toggle('active',l===active));
    };
    window.addEventListener('scroll',highlight,{passive:true});
    requestAnimationFrame(highlight);
  }
  bind(); theme(saved('dark',false));
  config={...defaults};
  const stored=saved('config',null);
  if(stored) {
    const prior=Object.fromEntries(Object.keys(defaults).map(k=>[k,stored[k]]));
    try {Rotation.backtest([['2020-01-01',1,1]],prior); config=prior;} catch { /* Ignore old formats. */ }
  }
  try {apply(window.ROTATION_DATA.rows,config);}
  catch(err){error(null,window.ROTATION_DATA?err:Error('未找到内置行情，请通过数据管理导入 CSV。'));}
  if (location.origin === 'https://johnross8167.github.io') refreshQuotes();
})();
