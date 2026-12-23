#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Refresh official platform feed snapshots for the static web build.

GitHub Pages cannot call the music platform APIs directly because of CORS.
This script runs in GitHub Actions, pulls the platforms' own recommendation
feeds/charts (no keyword search / no self-built library), resolves playable
audio URLs, and writes same-origin JSON used by the default feed.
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


NETEASE_API = 'https://music.163.com/api'
NETEASE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Referer': 'https://music.163.com/',
}
QQ_TOPLIST = 'https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg'
QQ_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Referer': 'https://y.qq.com/',
}
VKEYS_BASE = 'https://api.vkeys.cn/v2/music/tencent'


def write_feed(path, source, tracks, now):
    catalog = {
        'generated_at': now,
        'generated_at_iso': datetime.datetime.fromtimestamp(now, datetime.timezone.utc).isoformat(),
        'source': source,
        'count': len(tracks),
        'expires_at': min([int(t.get('expireAt') or (now + 3600)) for t in tracks] or [now + 3600]),
        'tracks': tracks,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(path)
    print(f'wrote {path} tracks={len(tracks)} bytes={path.stat().st_size}', file=sys.stderr)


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


def build_qishui(now):
    found = {}
    for _ in range(4):
        try:
            items = qishui_feed_open(20)
        except Exception as e:  # noqa: BLE001
            print('qishui feed failed:', e, file=sys.stderr)
            continue
        for it in items:
            tid = str(it.get('id') or '')
            if not tid or tid in found:
                continue
            title = clean_title(it.get('name'))
            if not title:
                continue
            found[tid] = it
        time.sleep(0.5)
    ids = list(found.keys())[:80]
    print(f'qishui official feed: {len(ids)} candidates, resolving...', file=sys.stderr)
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
        if dur < 30:
            continue
        tracks.append({
            'id': tid,
            'source': 'qishui',
            'sourceId': tid,
            'title': clean_title(r.get('title')) or clean_title(it.get('name')),
            'artist': it.get('artist') or r.get('artist') or '未知歌手',
            'album': it.get('album') or '',
            'coverUrl': it.get('cover') or r.get('coverUrl') or '',
            'duration': dur,
            'audioUrl': r['url'],
            'qualityTag': '高音质',
            'styles': ['official'],
            'expireAt': expire_from_url(r['url'], now),
        })
    return tracks


def netease_candidate(it):
    s = (it or {}).get('song') or it or {}
    sid = s.get('id')
    if not sid:
        return None
    artists = [a.get('name') for a in (s.get('artists') or s.get('ar') or []) if a and a.get('name')]
    album = s.get('album') or s.get('al') or {}
    cover = album.get('picUrl') or (it or {}).get('picUrl') or ''
    dur = int(round(float(s.get('duration') or s.get('dt') or 0) / 1000))
    return {
        'id': str(sid),
        'name': s.get('name') or (it or {}).get('name') or '',
        'artist': ' / '.join(artists) or '未知歌手',
        'album': album.get('name') or '',
        'cover': cover,
        'duration': dur,
    }


def netease_resolve(tid):
    for br in ('320000', '128000'):
        try:
            url = NETEASE_API + '/song/enhance/player/url?id=' + urllib.parse.quote(tid) + '&ids=' + urllib.parse.quote('[' + tid + ']') + '&br=' + br
            j = http_json(url, timeout=16, headers=NETEASE_HEADERS, tries=2)
            d = ((j or {}).get('data') or [None])[0]
            if d and d.get('url') and not d.get('freeTrialInfo'):
                u = str(d.get('url')).replace('http://', 'https://')
                brnum = int(d.get('br') or br)
                return {
                    'url': u,
                    'duration': int(round(float(d.get('time') or 0) / 1000)),
                    'qualityTag': '320k' if brnum >= 320000 else '128k',
                }
        except Exception:  # noqa: BLE001
            pass
    return None


def build_netease(now):
    try:
        j = http_json(NETEASE_API + '/personalized/newsong?limit=40', timeout=20, headers=NETEASE_HEADERS)
    except Exception as e:  # noqa: BLE001
        print('netease feed failed:', e, file=sys.stderr)
        return []
    found = {}
    for it in ((j or {}).get('result') or []):
        c = netease_candidate(it)
        if c and c['id'] not in found and c['name']:
            found[c['id']] = c
    ids = list(found.keys())[:40]
    print(f'netease official feed: {len(ids)} candidates, resolving...', file=sys.stderr)
    resolved = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(netease_resolve, tid): tid for tid in ids}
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
        dur = int(it.get('duration') or r.get('duration') or 0)
        if dur < 30:
            continue
        tracks.append({
            'id': tid,
            'source': 'netease',
            'sourceId': tid,
            'title': it['name'],
            'artist': it['artist'],
            'album': it['album'],
            'coverUrl': str(it.get('cover') or '').replace('http://', 'https://'),
            'duration': dur,
            'audioUrl': r['url'],
            'qualityTag': r.get('qualityTag') or '320k',
            'styles': ['official'],
            'expireAt': now + 3600,
            'meta': {'urlId': tid},
        })
    return tracks


def fetch_qq_candidates():
    found = {}
    for topid in ('26', '27', '4', '62', '5'):
        try:
            url = QQ_TOPLIST + '?topid=' + topid + '&format=json&num=50&page=1'
            j = http_json(url, timeout=18, headers=QQ_HEADERS, tries=2)
        except Exception as e:  # noqa: BLE001
            print('qq chart failed', topid, e, file=sys.stderr)
            continue
        for it in ((j or {}).get('songlist') or []):
            d = (it or {}).get('data') or {}
            mid = d.get('songmid') or ''
            if not mid or mid in found:
                continue
            found[mid] = {
                'id': mid,
                'name': d.get('songname') or '',
                'artist': ' / '.join([s.get('name') for s in (d.get('singer') or []) if s and s.get('name')]) or '未知歌手',
                'album': d.get('albumname') or '',
                'cover': ('https://y.qq.com/music/photo_new/T002R300x300M000' + d.get('albummid') + '.jpg') if d.get('albummid') else '',
                'duration': int(d.get('interval') or 0),
            }
    return list(found.values())


def qq_official_vkey(mid):
    try:
        param = {'guid': '10000', 'songmid': [mid], 'songtype': [0], 'uin': '0', 'loginflag': 1, 'platform': '20'}
        data = {'req_0': {'module': 'vkey.GetVkeyServer', 'method': 'CgiGetVkey', 'param': param},
                'comm': {'uin': 0, 'format': 'json', 'ct': 24, 'cv': 0}}
        u = 'https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=' + urllib.parse.quote(json.dumps(data))
        j = http_json(u, timeout=14, headers=QQ_HEADERS, tries=2)
        inf = ((j.get('req_0') or {}).get('data', {}).get('midurlinfo') or [{}])[0]
        purl = str(inf.get('purl') or '')
        if not purl:
            return None
        full = 'https://ws.stream.qqmusic.qq.com/' + purl.lstrip('/')
        req = urllib.request.Request(full, headers={'User-Agent': NETEASE_HEADERS['User-Agent'], 'Range': 'bytes=0-1023'})
        with urllib.request.urlopen(req, timeout=10) as r:
            ct = str(r.headers.get('content-type') or '').lower()
            if r.status not in (200, 206) or not ('audio' in ct or 'mpeg' in ct or 'mp4' in ct or 'octet-stream' in ct):
                return None
        return {'url': full, 'duration': 0, 'qualityTag': '高音质'}
    except Exception:  # noqa: BLE001
        return None


def qq_resolve(mid):
    official = qq_official_vkey(mid)
    if official:
        return official
    for q in ('4', '8'):
        try:
            url = VKEYS_BASE + '?' + urllib.parse.urlencode({'mid': mid, 'quality': q})
            j = http_json(url, timeout=16, headers={'User-Agent': NETEASE_HEADERS['User-Agent']}, tries=2)
            if str(j.get('code')) != '200':
                continue
            d = j.get('data')
            if isinstance(d, list):
                d = d[0] if d else None
            if not isinstance(d, dict) or not d.get('url'):
                continue
            quality = str(d.get('quality') or '')
            if '试听' in quality:
                continue
            u = str(d['url']).replace('http://', 'https://')
            # 只保留真正可播的完整音频直链，避免把 404 的试听/失效链接写进快照
            try:
                req = urllib.request.Request(u, headers={'User-Agent': NETEASE_HEADERS['User-Agent'], 'Range': 'bytes=0-1023'})
                with urllib.request.urlopen(req, timeout=10) as r:
                    ct = str(r.headers.get('content-type') or '').lower()
                    if r.status not in (200, 206) or not ('audio' in ct or 'mpeg' in ct or 'mp4' in ct or 'octet-stream' in ct):
                        continue
            except Exception:  # noqa: BLE001
                continue
            return {'url': u, 'duration': 0, 'qualityTag': quality or '高音质'}
        except Exception:  # noqa: BLE001
            pass
    return None


def build_qq(now):
    cands = fetch_qq_candidates()
    ids = cands[:180]
    print(f'qq official charts: {len(ids)} candidates, resolving...', file=sys.stderr)
    resolved = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(qq_resolve, c['id']): c['id'] for c in ids}
        for fut in concurrent.futures.as_completed(futs):
            mid = futs[fut]
            try:
                r = fut.result()
            except Exception:  # noqa: BLE001
                r = None
            if r and r.get('url'):
                resolved[mid] = r
    tracks = []
    for it in ids:
        r = resolved.get(it['id'])
        if not r:
            continue
        dur = int(it.get('duration') or r.get('duration') or 0)
        if dur < 30:
            continue
        tracks.append({
            'id': it['id'],
            'source': 'qq',
            'sourceId': it['id'],
            'title': it['name'],
            'artist': it['artist'],
            'album': it['album'],
            'coverUrl': it.get('cover') or '',
            'duration': dur,
            'audioUrl': r['url'],
            'qualityTag': r.get('qualityTag') or '高音质',
            'styles': ['official'],
            'expireAt': now + 3600,
            'meta': {'mid': it['id']},
        })
    return tracks


def main():
    now = int(time.time())
    ok = 0
    for name, path, fn in [
        ('qishui', OUT.parent / 'qishui_catalog.json', build_qishui),
        ('netease', OUT.parent / 'netease_feed.json', build_netease),
        ('qq', OUT.parent / 'qq_feed.json', build_qq),
    ]:
        try:
            tracks = fn(now)
        except Exception as e:  # noqa: BLE001
            print(f'{name} build failed:', e, file=sys.stderr)
            tracks = []
        if tracks:
            write_feed(path, name, tracks, now)
            ok += 1
        else:
            print(f'{name}: no playable official tracks, keep previous file', file=sys.stderr)
    if not ok:
        sys.exit(1)


if __name__ == '__main__':
    main()
