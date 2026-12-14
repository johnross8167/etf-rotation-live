"""Refresh daily closes for the offline dashboard. Python 3.10+, no dependencies."""

import argparse
import json
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


OUTPUT = Path(__file__).resolve().parents[1] / "data" / "quotes.js"
PREFIX = "window.ROTATION_DATA = "
SOURCE = "国证指数 · 中证指数 · 腾讯财经 · 深交所"
FEED_ERRORS = (OSError, HTTPException, RuntimeError, ValueError, LookupError, TypeError, OverflowError)
SHANGHAI = timezone(timedelta(hours=8))
START = "2013-01-04"
LISTED = "2019-01-18"  # First trading day of 512890.
ETF_CODES = ("sz159915", "sh512890")
# Do not impute missing observations. Tencent has no 159915 bar on Feb 8.
# 512890 did not trade on the Oct 22 split date (SSE announcement 2021-10-25).
GAPS = {("sz159915", "2021-02-08"), ("sh512890", "2021-10-22")}


def cutoff(now):
    local = now.astimezone(SHANGHAI)
    return local.date() - timedelta(days=(local.hour, local.minute) < (16, 30))


def get_data(url):
    req = Request(url, headers={"User-Agent": "Mozilla/5.0 (ETF rotation research)"})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=25) as response:
                return json.load(response)["data"]
        except (URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as error:
            if isinstance(error, HTTPError) and error.code not in (502, 503, 504):
                raise RuntimeError(f"{urlsplit(url).hostname} 返回 HTTP {error.code}") from error
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def add(series, day, close):
    if date.fromisoformat(day).isoformat() != day or day in series:
        raise ValueError(f"日期格式错误或数据重复: {day}")
    value = float(close)
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{day} 收盘价无效")
    series[day] = value


def csi(end, start):
    rows = get_data("https://www.csindex.com.cn/csindex-home/perf/index-perf"
                    f"?indexCode=H30269&startDate={start:%Y%m%d}&endDate={end:%Y%m%d}")
    result = {}
    for row in rows:
        if row["indexCode"] != "H30269":
            raise ValueError("中证返回了错误的指数代码")
        day = datetime.strptime(row["tradeDate"], "%Y%m%d").date().isoformat()
        add(result, day, row["close"])
    return result


def cni(end, start):
    rows = get_data("https://hq.cnindex.com.cn/market/market/getIndexDailyDataWithDataFormat"
                    f"?indexCode=399006&startDate={start}&endDate={end}&frequency=day")
    if rows["indexCode"] != "399006":
        raise ValueError("国证返回了错误的指数代码")
    result = {}
    for row in rows["data"]:
        add(result, row[0], row[5])
    return result


def szse_close(day, prior):
    """Read only a confirmed closing print, never the intraday last price."""
    quote = get_data("https://www.szse.cn/api/market/ssjjhq/getTimeData?marketId=1&code=399006")
    stamp = datetime.fromisoformat(quote["marketTime"])
    final = quote["picupdata"][-1]
    # 'close' is the previous close. 'now' equals the final tick after the auction.
    price = float(quote["now"])
    if (quote["code"] != "399006" or stamp.date().isoformat() != day or stamp.hour < 15
            or final[0] != "15:00" or float(final[1]) != price
            or not math.isclose(float(quote["close"]), prior, abs_tol=0.02)
            or not 0 < float(quote["low"]) <= price <= float(quote["high"])):
        raise ValueError("深交所收盘时间、指数代码或前收点位不匹配")
    return price


def tencent(code, end, start):
    # A two-year interval stays below the provider's limit of 640 observations.
    if code in ETF_CODES:
        start = max(start, date.fromisoformat(LISTED))
    key = "day" if code == "sz399006" else "hfqday"
    result = {}
    for year in range(start.year, end.year + 1, 2):
        first = max(start, date(year, 1, 1))
        last = min(end, date(year + 1, 12, 31))
        bars = get_data("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get"
                        f"?param={code},day,{first},{last},640,hfq")
        if not bars:
            raise ValueError(f"{code} 未返回 {first} 至 {last} 的日线")
        for row in bars[code][key]:  # Never fall back to unadjusted ETF prices.
            add(result, row[0], row[2])
        if last < end:
            time.sleep(1)
    return result


def check_session(previous, row):
    day = date.fromisoformat(row[0])
    if day.weekday() >= 5 or not 0 < (day - date.fromisoformat(previous[0])).days <= 14:
        raise ValueError(f"{day} 交易日期或间隔异常")
    for old, new in zip(previous[1:], row[1:]):
        if new is not None and (not math.isfinite(new) or new <= 0):
            raise ValueError(f"{day} 收盘价无效")
        if old and new and abs(new / old - 1) > 0.25:
            raise ValueError(f"{day} 相邻收盘价变动超过 25%，需核对复权及数据源")


def refresh_indices(end, history, *, supplement=False):
    """Append only paired official closes. Never replace an existing day or ETF price."""
    if not history:
        raise ValueError("仅更新指数需已有行情快照")
    overlap = history[-30:]
    start = date.fromisoformat(overlap[0][0])
    growth = cni(end, start)
    dividend = csi(end, start)
    if not growth or not dividend or max(max(growth), max(dividend)) > str(end):
        raise ValueError("官方指数行情为空或超出请求日期")
    # CNI may post after CSI. A single delayed close can be checked against SZSE.
    # Never join an earlier closing value to a newer trading date.
    latest, prior = max(dividend), max(growth)
    if (supplement and latest > history[-1][0] and latest > prior
            and sum(day > prior for day in dividend) == 1):
        try:
            growth[latest] = szse_close(latest, growth[prior])
        except FEED_ERRORS as error:
            print(f"深交所未能核对 {latest}，仅使用国证和中证共同收盘。{error}", file=sys.stderr)
    last = min(max(growth), max(dividend))
    if last < overlap[0][0]:
        raise ValueError("官方指数与已有快照没有重合日期")
    for day, cyb, div, *_ in overlap:
        if day > last:
            break
        if day not in growth or day not in dividend:
            raise ValueError(f"{day} 官方对照数据有缺口")
        if abs(growth[day] / cyb - 1) > 0.002 or abs(dividend[day] / div - 1) > 0.002:
            raise ValueError(f"{day} 官方点位与快照偏差超过 0.2%")
    rows = list(history)
    pending = {day for day in growth if history[-1][0] < day <= last}
    if pending != {day for day in dividend if history[-1][0] < day <= last}:
        raise ValueError("两只指数新增交易日不完整")
    for day in sorted(pending):
        row = [day, round(growth[day], 2), dividend[day], None, None]
        check_session(rows[-1], row)
        rows.append(row)
    return rows


def align(official, dividend, growth, funds, end, start=START):
    # Use the exchange trading calendar. CSI also has non-trading-day entries
    # such as 2013-01-01 and 2018-06-18, which must not create trading signals.
    if min(growth) != start or max(dividend) != max(growth) or max(growth) > str(end):
        raise ValueError("指数起止日期异常，或两只指数的最近日期不同")
    if set(official) - set(growth):
        raise ValueError("腾讯行情缺少国证交易日")
    if set(growth) - set(dividend):
        raise ValueError("中证行情有缺口")
    if any(set(quotes) - set(growth) for quotes in funds.values()):
        raise ValueError("创业板日线未覆盖 ETF 报价日期")
    rows = []
    last_official = max(official)
    for day in sorted(growth):
        if day not in official and (day < last_official or len(rows) < len(growth) - 3):
            raise ValueError(f"{day} 缺少国证核对数据")
        # CNI occasionally publishes the latest close later than Tencent.
        close = round(official.get(day, growth[day]), 2)
        if abs(close / growth[day] - 1) > 0.002:
            raise ValueError(f"{day} 创业板两个来源的收盘点位相差超过 0.2%")
        row = [day, close, dividend[day]]
        for code in ETF_CODES:
            price = funds[code].get(day) if day >= LISTED else None
            if price is None and day >= LISTED and (code, day) not in GAPS:
                raise ValueError(f"{day} 缺少 {code} 后复权收盘价")
            row.append(price)
        if rows:
            check_session(rows[-1], row)
        rows.append(row)
    return rows


def refresh(end, history=()):
    # Recheck the latest 30 sessions for late official closes and corrections.
    # Full rebuilds need many more Tencent requests and may be rate-limited.
    offset = max(0, len(history) - 30)
    # Even a long sequence of index-only updates must be backfilled in full.
    while offset and history[offset - 1][3:] == [None, None]:
        offset -= 1
    start = date.fromisoformat(history[offset][0] if history else START)
    with ThreadPoolExecutor(max_workers=2) as pool:
        official = pool.submit(cni, end, start)
        dividend = pool.submit(csi, end, start)
        # Request one security at a time and stop on the first refusal.
        growth = tencent("sz399006", end, start)
        funds = {}
        for code in ETF_CODES:
            time.sleep(1)
            funds[code] = tencent(code, end, start)
    recent = align(official.result(), dividend.result(), growth, funds, end, str(start))
    if offset:
        check_session(history[offset - 1], recent[0])
    return list(history[:offset]) + recent


def read_snapshot(path):
    content = path.read_text(encoding="utf-8").strip()
    if not content.startswith(PREFIX) or not content.endswith(";"):
        raise ValueError("行情快照格式错误")
    return json.loads(content[len(PREFIX):-1])


def check_coverage(old, rows):
    by_day = {row[0]: row for row in rows}
    for row in old:
        updated = by_day.get(row[0])
        if not updated or any(value is not None and updated[i] is None
                              for i, value in enumerate(row[1:], 1)):
            raise ValueError(f"{row[0]} 刷新后交易日期或行情减少，已保留原快照")


def update_auto(end, history):
    """Prefer complete daily quotes. Degrade only to independently verified index data."""
    try:
        rows = refresh(end, history)
        check_coverage(history, rows)
        return rows, "full"
    except FEED_ERRORS as error:
        if not history:
            raise
        print(f"完整行情暂不可用，改为核对官方指数。{error}", file=sys.stderr)
    return refresh_indices(end, history, supplement=True), "indices"


def write_snapshot(path, rows, now):
    if path.exists():
        old = read_snapshot(path)["rows"]
        if old == rows:
            return False
        check_coverage(old, rows)
    payload = {"source": SOURCE, "updated": now.isoformat(timespec="seconds"), "rows": rows}
    encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".js.tmp")
    temp.write_text(PREFIX + encoded.replace("],[", "],\n[") + ";\n", encoding="utf-8", newline="\n")
    temp.replace(path)
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--auto", action="store_true",
                      help="try full quotes, then verified index closes on provider failure")
    mode.add_argument("--full", action="store_true", help="rebuild the history from 2013")
    mode.add_argument("--indices-only", action="store_true",
                      help="append paired official index closes without contacting Tencent")
    args = parser.parse_args()
    try:
        old_rows = [] if args.full or not OUTPUT.exists() else read_snapshot(OUTPUT)["rows"]
        end = cutoff(datetime.now(SHANGHAI))
        if args.auto:
            quotes, actual = update_auto(end, old_rows)
        else:
            actual = "indices" if args.indices_only else "full"
            quotes = (refresh_indices if args.indices_only else refresh)(end, old_rows)
        changed = write_snapshot(OUTPUT, quotes, datetime.now(timezone.utc))
    except FEED_ERRORS as error:
        raise SystemExit(f"更新失败，未覆盖原行情快照。{error}") from error
    latest_pair = next((row[0] for row in reversed(quotes) if row[3] and row[4]), "none")
    print(f"{'Updated' if changed else 'Unchanged'}: mode={actual} sessions={len(quotes)} "
          f"indices={quotes[-1][0]} ETF={latest_pair}")
