#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Refresh docs/qishui_catalog.json with fresh, full-length Qishui tracks.

The public web build (GitHub Pages) cannot call Qishui APIs directly because of
CORS.  This script runs in GitHub Actions, collects fresh/style-matched Qishui
tracks with playable (unencrypted) audio URLs, and commits a small static
catalog that the web app reads same-origin.  Audio URLs are signed and expire
after ~24h, so the workflow refreshes the catalog periodically.
"""
import concurrent.futures
import datetime
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'docs' / 'qishui_catalog.json'

UA_MOBILE = ('Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) '
             'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1')
UA_OPEN = 'LunaOpenSDK/1.0.10'
ALT_BASE = 'https://qs.91lx.cn/'
OPEN_API = 'https://open.douyin.com/api/luna/v1/platform'
TOKEN_API = 'https://open.qishui.com/api/luna/v1/platform/client/token/get/'

# style id -> search queries on Qishui (matches POP_STYLE_PROFILES ids in app.js)
STYLE_QUERIES = [
    ('douyin', ['抖音热歌2026', '热梗翻唱', '慢摇2026']),
    ('anime', ['二次元电音', 'Funk 音乐', 'Phonk']),
    ('ambient', ['氛围感纯音乐']),
    ('guofeng', ['国风新歌', '新中式国风']),
    ('game', ['游戏高燃BGM']),
    ('emo', ['2026最新热歌']),
    ('rap', ['说唱新歌']),
    ('global', ['欧美新歌', 'K-Pop新歌', '日语新歌']),
    ('fit', ['电子舞曲']),
    ('fresh', ['2026新歌']),
]
MAX_PER_QUERY = 12
MAX_TOTAL = 120

BAD_TITLE = re.compile(
    r'合集|串烧|歌单|盘点|TOP\s*\d+|热歌榜|车载|最火歌曲|DJ舞曲|怀旧|经典老歌|'
    r'80年代|90年代|老歌|粤语经典|港台经典|经典回顾|纯音乐合集', re.I)


def http_json(url, timeout=20, headers=None, tries=3):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=dict({'User-Agent': UA_MOBILE, 'Accept': 'application/json'}, **(headers or {})))
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode('utf-8', 'replace'))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.2 * (attempt + 1))
    raise last


def http_text(url, timeout=20, tries=2):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA_MOBILE})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.0)
    raise last


def expire_from_url(url, now):
    """Extract the signed-expire hex timestamp from a Douyin CDN path if valid."""
    try:
        path = urllib.parse.urlparse(url).path
        m = re.search(r'/([0-9a-f]{8})/', path)
        if m:
            ts = int(m.group(1), 16)
            if now + 5 * 60 < ts <= now + 48 * 3600:
                return ts
    except Exception:  # noqa: BLE001
        pass
    return now + 2 * 3600


def alt_search(q, limit=20):
    url = ALT_BASE + '?' + urllib.parse.urlencode({'action': 'search', 'q': q})
    j = http_json(url, timeout=18)
    items = ((j or {}).get('data') or {}).get('items') or []
    return items[:limit]


def alt_track(tid):
    url = ALT_BASE + '?' + urllib.parse.urlencode({'action': 'track', 'id': tid})
    j = http_json(url, timeout=18)
    d = (j or {}).get('data') or {}
    s = d.get('stream') or {}
    t = d.get('track') or {}
    if not s.get('url') or s.get('preview'):
        return None
    return {
        'url': s['url'],
        'duration': int(round(float(s.get('duration') or t.get('duration') or 0))),
        'coverUrl': t.get('cover_large') or t.get('cover') or '',
        'title': t.get('name') or '',
        'artist': t.get('artist') or ' / '.join(t.get('artists') or []),
    }


def share_track(tid):
    """Fallback: Qishui share page SSR audio URL (unencrypted, 128k AAC)."""
    url = 'https://music.douyin.com/qishui/share/track?track_id=' + urllib.parse.quote(str(tid))
    html = http_text(url, timeout=16)
    m = re.search(r'_ROUTER_DATA\s*=\s*(\{.*?\});', html, re.S)
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
    except Exception:  # noqa: BLE001
        return None
    ld = data.get('loaderData') or {}
    page = ld.get('track_page')
    if not page:
        for v in ld.values():
            if isinstance(v, dict) and v.get('audioWithLyricsOption'):
                page = v
                break
    a = (page or {}).get('audioWithLyricsOption') or {}
    if not a.get('url') or a.get('encrypt'):
        return None
    dur = float(a.get('duration') or 0)
    ps = float(a.get('previewStart') or 0)
    pe = float(a.get('previewEnd') or dur or 0)
    if ps > 1 or (dur > 0 and pe > 0 and pe < dur - 2):
        return None
    return {
        'url': a['url'],
        'duration': int(round(dur)),
        'coverUrl': a.get('coverURL') or '',
        'title': a.get('trackName') or '',
        'artist': a.get('artistName') or '',
    }


def qishui_token():
    # Small query works reliably and returns the current client token.
    url = TOKEN_API + '?' + urllib.parse.urlencode({'aid': '765213', 'trigger_type': 'cold_start'})
    j = http_json(url, timeout=15, headers={'User-Agent': UA_OPEN})
    tok = (j or {}).get('client_token')
    if not tok:
        raise RuntimeError('no qishui client token')
    return tok


def qishui_open_common():
    now = int(time.time())
    return {
        'aid': '765213', 'app_id': '765213', 'app_name': 'byte_autoservice_lite',
        'version_code': '100010', 'version_name': '1.0.10', 'channel': 'bydSong',
        'sdk_aid': '753999', 'caller_name': 'luna_open_sdk', 'sdk_version_code': '100000100',
        'sdk_version_name': '0.0.1', 'sdk_channel': 'Test', 'vehicle_type': 'BYD',
        'device_brand': 'BYD', 'device_type': 'BYD', 'device_platform': 'android',
        'resolution': '1920x1080', 'os_version': '13', 'ac': 'wifi',
        'device_id': '7382910461829304751', 'did': '7382910461829304751',
        'iid': '7382910461829304751', 'vehicle_id': 'qishui-7382910461829304751',
        '_timestamp': str(now), '_nonce': str(int(time.time() * 1000) % 65535 + 1),
    }


def qishui_search_open(q, limit=20):
    tok = qishui_token()
    p = qishui_open_common()
    p.update({'q': q, 'search_type': 'track', 'cursor': '0', 'search_id': str(uuid.uuid4()),
              'from_search_id': '', 'search_method': 'input', 'search_scene': 'main', 'scene_name': 'search'})
    j = http_json(OPEN_API + '/search/?' + urllib.parse.urlencode(p), timeout=25,
                  headers={'User-Agent': UA_OPEN, 'access-token': tok})
    out = []
    for g in ((j or {}).get('data') or {}).get('result_groups') or []:
        for it in g.get('data') or []:
            tr = ((it or {}).get('entity') or {}).get('track')
            if not tr or not (tr.get('base_info') or {}).get('id'):
                continue
            b = tr['base_info']
            rel = tr.get('related_info') or {}
            di = tr.get('display_info') or {}
            cover = ''
            cu = di.get('cover_url') or {}
            if isinstance(cu, dict):
                base = ((cu.get('urls') or ['https://p3-luna.douyinpic.com/img/'])[0])
                uri = cu.get('uri') or ''
                if uri:
                    tpl = ('~' + cu['template']) if cu.get('template') else ('~' + (cu.get('template_prefix') or 'tplv-b829550vbb') + '-resize:400:400.webp')
                    cover = base + uri + tpl
                else:
                    cover = cu.get('url') or ''
            out.append({
                'id': str(b['id']), 'name': b.get('name') or '', 'album': (rel.get('album_link') or {}).get('name') or '',
                'artist': ' / '.join([a.get('name') for a in (rel.get('artist_links') or []) if a and a.get('name')]),
                'cover': cover, 'duration': int(round(float(b.get('duration_ms') or 0) / 1000)),
                'raw_plays': ((tr.get('media_stats') or {}).get('count_played') or 0),
            })
            if len(out) >= limit:
                return out
    return out


def qishui_feed_open(limit=20):
    tok = qishui_token()
    p = qishui_open_common()
    p.update({'count': str(limit), 'is_first_request': 'true', 'with_client_cache': 'false', 'is_did_first_request': 'false'})
    j = http_json(OPEN_API + '/feed/song-tab/?' + urllib.parse.urlencode(p), timeout=25,
                  headers={'User-Agent': UA_OPEN, 'access-token': tok})
    out = []
    for it in ((j or {}).get('data') or {}).get('items') or []:
        tr = (((it or {}).get('entity') or {}).get('media') or {}).get('track_entity')
        if not tr or not (tr.get('base_info') or {}).get('id'):
            continue
        b = tr['base_info']
        rel = tr.get('related_info') or {}
        di = tr.get('display_info') or {}
        cover = ''
        cu = di.get('cover_url') or {}
        if isinstance(cu, dict):
            base = ((cu.get('urls') or ['https://p3-luna.douyinpic.com/img/'])[0])
            uri = cu.get('uri') or ''
            if uri:
                tpl = ('~' + cu['template']) if cu.get('template') else ('~' + (cu.get('template_prefix') or 'tplv-b829550vbb') + '-resize:400:400.webp')
                cover = base + uri + tpl
            else:
                cover = cu.get('url') or ''
        out.append({
            'id': str(b['id']), 'name': b.get('name') or '', 'album': (rel.get('album_link') or {}).get('name') or '',
            'artist': ' / '.join([a.get('name') for a in (rel.get('artist_links') or []) if a and a.get('name')]),
            'cover': cover, 'duration': int(round(float(b.get('duration_ms') or 0) / 1000)),
        })
    return out


def clean_title(t):
    t = re.sub(r'\s+', ' ', str(t or '')).strip()
    return t


def usable_item(it):
    title = clean_title(it.get('name'))
    if not title or BAD_TITLE.search(title):
        return False
    dur = float(it.get('duration') or 0)
    if dur < 45 or dur > 900:
        return False
    return bool(it.get('id'))


def resolve_one(tid):
    try:
        r = alt_track(tid)
        if r and r.get('url'):
            return r
    except Exception:  # noqa: BLE001
        pass
    try:
        return share_track(tid)
    except Exception:  # noqa: BLE001
        return None


def main():
    now = int(time.time())
    found = {}  # id -> item dict

    def add(it, style):
        tid = str(it.get('id') or '')
        if not tid or not usable_item(it):
            return
        cur = found.get(tid)
        if not cur:
            cur = {
                'id': tid,
                'title': clean_title(it.get('name')),
                'artist': it.get('artist') or '未知歌手',
                'album': it.get('album') or '',
                'coverUrl': it.get('cover') or it.get('cover_large') or '',
                'duration': int(round(float(it.get('duration') or 0))),
                'styles': [],
            }
            found[tid] = cur
        if style and style not in cur['styles']:
            cur['styles'].append(style)

    # 1) Qishui official recommendation feed (fresh picks)
    feed_ok = 0
    try:
        for it in qishui_feed_open(20):
            before = len(found)
            add(it, 'feed')
            if len(found) > before:
                feed_ok += 1
    except Exception as e:  # noqa: BLE001
        print('feed failed:', e, file=sys.stderr)

    # 2) Style searches via qs.91lx.cn (fast, gives full metadata); fallback to open API search
    for style, queries in STYLE_QUERIES:
        for q in queries:
            items = []
            try:
                items = alt_search(q, 20)
            except Exception as e:  # noqa: BLE001
                print('alt search failed:', q, e, file=sys.stderr)
            if not items:
                try:
                    items = qishui_search_open(q, 20)
                except Exception as e:  # noqa: BLE001
                    print('open search failed:', q, e, file=sys.stderr)
            n = 0
            for it in items:
                if n >= MAX_PER_QUERY:
                    break
                before = len(found)
                add(it, style)
                if len(found) > before:
                    n += 1

    # Balance the catalog across every style (so user-style learning always has tracks).
    selected = []
    picked = set()

    def pick(tid):
        if tid in picked or len(selected) >= MAX_TOTAL:
            return False
        picked.add(tid)
        selected.append(tid)
        return True

    # 1) fresh feed picks first (up to 16)
    for tid, it in found.items():
        if len(selected) >= 16:
            break
        if 'feed' in it['styles']:
            pick(tid)
    # 2) round-robin across style groups so late groups are not starved
    by_style = {}
    for tid, it in found.items():
        for st in it['styles']:
            by_style.setdefault(st, []).append(tid)
    for rnd in range(MAX_PER_QUERY):
        for style, _ in STYLE_QUERIES:
            for tid in by_style.get(style, [])[rnd:rnd + 1]:
                pick(tid)
        if len(selected) >= MAX_TOTAL:
            break
    # 3) any remaining candidates fill leftover slots
    for tid in found.keys():
        if len(selected) >= MAX_TOTAL:
            break
        pick(tid)

    # 4) Resolve full-length unencrypted audio URLs concurrently
    ids = selected
    print(f'candidates: {len(ids)} (feed {feed_ok}), resolving...', file=sys.stderr)
    resolved = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(resolve_one, tid): tid for tid in ids}
        for fut in concurrent.futures.as_completed(futs):
            tid = futs[fut]
            try:
                r = fut.result()
            except Exception:  # noqa: BLE001
                r = None
            if r and r.get('url'):
                resolved[tid] = r

    tracks = []
    for tid in ids:
        it = found[tid]
        r = resolved.get(tid)
        if not r:
            continue
        dur = int(r.get('duration') or it.get('duration') or 0)
        if dur < 45:
            continue
        tracks.append({
            'id': tid,
            'source': 'qishui',
            'sourceId': tid,
            'title': clean_title(r.get('title')) or it['title'],
            'artist': it['artist'] or r.get('artist') or '未知歌手',
            'album': it['album'],
            'coverUrl': it['coverUrl'] or r.get('coverUrl') or '',
            'duration': dur,
            'audioUrl': r['url'],
            'qualityTag': '高音质',
            'styles': it['styles'],
            'expireAt': expire_from_url(r['url'], now),
        })

    # keep the freshest / feed picks first, then grouped styles
    def score(t):
        return (0 if 'feed' in t['styles'] else 1, t['id'])
    tracks.sort(key=score)

    catalog = {
        'generated_at': now,
        'generated_at_iso': datetime.datetime.fromtimestamp(now, datetime.timezone.utc).isoformat(),
        'source': 'qishui',
        'count': len(tracks),
        'expires_at': min([t['expireAt'] for t in tracks] or [now + 3600]),
        'tracks': tracks,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(OUT)
    style_counts = {}
    for t in tracks:
        for s in t['styles']:
            style_counts[s] = style_counts.get(s, 0) + 1
    print(f'wrote {OUT} tracks={len(tracks)} bytes={OUT.stat().st_size} styles={style_counts}', file=sys.stderr)
    if not tracks:
        sys.exit(1)


if __name__ == '__main__':
    main()
