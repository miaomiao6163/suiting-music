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
PERSONALIZED_PLAYLIST_URL = 'https://qishui.douyin.com/s/i46PyMv3/'
PERSONALIZED_FALLBACK_PLAYLIST_ID = '7294213437088546853'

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


def qishui_search_open(q, limit=20, tok=None):
    tok = tok or qishui_token()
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


def write_feed(path, source, tracks, now, extra=None):
    catalog = {
        'generated_at': now,
        'generated_at_iso': datetime.datetime.fromtimestamp(now, datetime.timezone.utc).isoformat(),
        'source': source,
        'count': len(tracks),
        'expires_at': min([int(t.get('expireAt') or (now + 3600)) for t in tracks] or [now + 3600]),
        'tracks': tracks,
    }
    if extra:
        catalog.update(extra)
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



# ============================================================================
# V1.0.14：基于用户的汽水「我喜欢的音乐」歌单生成个性化发现流
# 思路：以歌单中常听歌手为种子，搜索他们未被收藏的歌；再从汽水官方发现流里
# 按歌单曲风过滤补充新歌。所有歌单内歌曲都会被排除，保证是“发现新歌”。
# ============================================================================
STYLE_KEYWORDS = [
    ('phonk', 5), ('slowed', 4), ('reverb', 3), ('funk', 4), ('montagem', 4),
    ('remix', 2), ('dj', 2), ('ost', 3), ('anime', 3), ('japanese', 2),
    ('brazilian', 3), ('game', 3), ('rap', 2), ('r&b', 2), ('rnb', 2),
    ('eurobeat', 3), ('synthwave', 3), ('hip hop', 2), ('hip-hop', 2),
    ('city pop', 2), ('rock', 1), ('piano', 1),
]
PERSONALIZED_JUNK = re.compile(
    r'合集|串烧|歌单|盘点|TOP\s*\d+|热歌榜|最火|车载|经典老歌|怀旧|抖音|外网新|'
    r'高燃版|超燃版|氛围版|氛围感|混音版|加速版|DJ版|DJ混音|Cover|翻唱|伴奏|铃声|'
    r'片段|试听|纯音乐合集|0\.\dX|Sped Up|Speed Up|Nightcore|慢摇|酒吧|夜店|蹦迪|DJ舞曲|土嗨|硬曲|R&B版', re.I)


def _norm_text(s):
    return re.sub(r'[^0-9a-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+', '', str(s or '').casefold())


def _base_title(s):
    x = re.sub(r'[\(（\[【].*?[\)）\]】]', ' ', str(s or ''))
    x = re.sub(r'\b(live|remix|slowed|reverb|sped\s*up|speed\s*up|version|ver\.?|edit|cover|inst\.?|instrumental)\b', ' ', x, flags=re.I)
    return _norm_text(x)


def _style_score(text):
    low = str(text or '').casefold()
    return sum(w for kw, w in STYLE_KEYWORDS if kw in low)


def resolve_personalized_playlist_id(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA_MOBILE})
        with urllib.request.urlopen(req, timeout=20) as r:
            final = r.url or ''
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(final).query)
        pid = (qs.get('playlist_id') or [''])[0]
        if pid:
            return str(pid)
        m = re.search(r'playlist[_-]?id[=/](\d+)', final)
        if m:
            return m.group(1)
    except Exception:  # noqa: BLE001
        pass
    return PERSONALIZED_FALLBACK_PLAYLIST_ID


_PLAYLIST_SEED_CACHE = {}

def qishui_playlist_seed(playlist_id):
    key = str(playlist_id)
    if key not in _PLAYLIST_SEED_CACHE:
        _PLAYLIST_SEED_CACHE[key] = qishui_playlist_tracks(playlist_id)
    return _PLAYLIST_SEED_CACHE[key]


def qishui_playlist_tracks(playlist_id):
    out = []
    seen = set()
    title = ''
    cursor = '0'
    for _ in range(12):
        tok = qishui_token()
        p = qishui_open_common()
        p.update({'playlist_id': str(playlist_id), 'owner_id': '', 'count': '100', 'cursor': str(cursor), 'type': '0'})
        j = http_json(OPEN_API + '/playlist/detail/?' + urllib.parse.urlencode(p), timeout=25,
                      headers={'User-Agent': UA_OPEN, 'access-token': tok})
        d = (j or {}).get('data') or {}
        if not title:
            title = (((d.get('playlist') or {}).get('base_info') or {}).get('title') or '')
        for e in d.get('media_entities') or []:
            tr = (e or {}).get('track_entity') or {}
            b = tr.get('base_info') or {}
            rel = tr.get('related_info') or {}
            tid = str(b.get('id') or '')
            if not tid or tid in seen:
                continue
            seen.add(tid)
            out.append({
                'id': tid,
                'title': clean_title(b.get('name') or ''),
                'artist': ' / '.join([a.get('name') for a in (rel.get('artist_links') or []) if a and a.get('name')]),
                'album': (rel.get('album_link') or {}).get('name') or '',
                'duration': int(round(float(b.get('duration_ms') or 0) / 1000)),
            })
        nxt = str(d.get('next_cursor') or '')
        if not d.get('has_more') or not nxt or nxt == cursor:
            break
        cursor = nxt
        time.sleep(0.2)
    if not out:
        # 开放接口失败时回退到分享页 SSR
        html = http_text('https://music.douyin.com/qishui/share/playlist?playlist_id=' + urllib.parse.quote(str(playlist_id)), timeout=20)
        m = re.search(r'_ROUTER_DATA\s*=\s*(\{.*?\});', html, re.S)
        if m:
            try:
                data = json.loads(m.group(1))
                pp = (data.get('loaderData') or {}).get('playlist_page') or {}
                title = title or (((pp.get('playlistInfo') or {}).get('title')) or '')
                for it in pp.get('medias') or []:
                    tr = (((it or {}).get('entity') or {}).get('track') or {})
                    tid = str(tr.get('id') or '')
                    if not tid or tid in seen:
                        continue
                    seen.add(tid)
                    out.append({
                        'id': tid,
                        'title': clean_title(tr.get('name') or ''),
                        'artist': ' / '.join([a.get('name') for a in (tr.get('artists') or []) if a and a.get('name')]),
                        'album': (tr.get('album') or {}).get('name') or '',
                        'duration': int(round(float(tr.get('duration') or 0) / 1000)),
                    })
            except Exception:  # noqa: BLE001
                pass
    return title, out


def _search_artist_candidates(artist, tok):
    try:
        return artist, qishui_search_open(artist, 15, tok=tok)
    except Exception:  # noqa: BLE001
        try:
            return artist, qishui_search_open(artist, 15)
        except Exception:  # noqa: BLE001
            return artist, []


def build_personalized(now):
    playlist_url = PERSONALIZED_PLAYLIST_URL
    playlist_id = resolve_personalized_playlist_id(playlist_url)
    title, seed = qishui_playlist_seed(playlist_id)
    print(f'personalized seed playlist: {title!r} id={playlist_id} tracks={len(seed)}', file=sys.stderr)
    if len(seed) < 10:
        raise RuntimeError('playlist seed too small: %s' % len(seed))

    seed_ids = {str(t['id']) for t in seed if t.get('id')}
    seed_titles = {_norm_text(t.get('title')) for t in seed if _norm_text(t.get('title'))}
    seed_base_titles = {_base_title(t.get('title')) for t in seed if _base_title(t.get('title'))}
    first_seen = {}
    artist_counts = {}
    for i, t in enumerate(seed):
        for a in str(t.get('artist') or '').split(' / '):
            a = a.strip()
            if not a or a in ('未知歌手', '未知艺术家', 'Various Artists'):
                continue
            if a not in first_seen:
                first_seen[a] = i
            artist_counts[a] = artist_counts.get(a, 0) + 1
    ordered = sorted(artist_counts.items(), key=lambda kv: (-kv[1], first_seen.get(kv[0], 9999)))
    top_artists = [a for a, _ in ordered[:64]]
    print('personalized top artists:', ', '.join(f'{a}x{artist_counts[a]}' for a in top_artists[:15]), file=sys.stderr)

    def clean_cand(it, artist):
        tid = str(it.get('id') or '')
        name = clean_title(it.get('name') or '')
        if not tid or not name or tid in seed_ids:
            return None
        if len(name) > 90 or PERSONALIZED_JUNK.search(name):
            return None
        nt = _norm_text(name)
        if nt in seed_titles or _base_title(name) in seed_base_titles:
            return None
        if len(nt) >= 6 and any(len(st) >= 6 and (nt in st or st in nt) for st in seed_titles):
            return None
        cand_artist = str(it.get('artist') or '')
        qa = _norm_text(artist)
        if not qa or qa not in _norm_text(cand_artist):
            return None
        dur = int(it.get('duration') or 0)
        if dur and (dur < 45 or dur > 720):
            return None
        return {
            'id': tid, 'name': name, 'artist': cand_artist, 'album': it.get('album') or '',
            'cover': it.get('cover') or '', 'duration': dur,
            'seedArtist': artist, 'origin': 'artist',
        }

    try:
        shared_tok = qishui_token()
    except Exception:  # noqa: BLE001
        shared_tok = None
    artist_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        futs = {ex.submit(_search_artist_candidates, a, shared_tok): a for a in top_artists}
        for fut in concurrent.futures.as_completed(futs):
            artist, items = fut.result()
            bucket = []
            for it in items or []:
                c = clean_cand(it, artist)
                if not c:
                    continue
                bucket.append(c)
                if len(bucket) >= 4:
                    break
            artist_map[artist] = bucket

    # 按歌手轮换抽取，保证口味均衡；歌单里的常听歌手优先
    ordered_cands = []
    seen_c = set()
    max_bucket = max([len(v) for v in artist_map.values()] or [0])
    for rnd in range(max_bucket):
        for artist in top_artists:
            bucket = artist_map.get(artist) or []
            if rnd < len(bucket):
                c = bucket[rnd]
                if c['id'] not in seen_c:
                    seen_c.add(c['id'])
                    ordered_cands.append(c)
    artist_cand_count = len(ordered_cands)

    # 汽水官方发现流里，按歌单曲风命中的新歌作为补充
    feed_cands = []
    try:
        for _ in range(3):
            for it in qishui_feed_open(20):
                tid = str(it.get('id') or '')
                name = clean_title(it.get('name') or '')
                if not tid or not name or tid in seed_ids or tid in seen_c:
                    continue
                if len(name) > 90 or PERSONALIZED_JUNK.search(name):
                    continue
                if _norm_text(name) in seed_titles or _base_title(name) in seed_base_titles:
                    continue
                dur = int(it.get('duration') or 0)
                if dur and (dur < 45 or dur > 720):
                    continue
                sc = _style_score(name + ' ' + str(it.get('artist') or ''))
                if sc < 3:
                    continue
                seen_c.add(tid)
                feed_cands.append({
                    'id': tid, 'name': name, 'artist': it.get('artist') or '未知歌手', 'album': it.get('album') or '',
                    'cover': it.get('cover') or '', 'duration': dur, 'origin': 'feed', 'styleScore': sc,
                })
            time.sleep(0.3)
    except Exception as e:  # noqa: BLE001
        print('personalized feed supplement failed:', e, file=sys.stderr)
    feed_cands.sort(key=lambda x: -x.get('styleScore', 0))
    feed_cands = feed_cands[:16]
    ordered_cands.extend(feed_cands)
    # 最多解析 150 首
    ordered_cands = ordered_cands[:260]
    print(f'personalized candidates: artist={artist_cand_count} feed={len(feed_cands)} total={len(ordered_cands)}; resolving...', file=sys.stderr)

    def resolve_fast(tid):
        try:
            r0 = alt_track(tid)
            return r0 if (r0 and r0.get('url')) else None
        except Exception:  # noqa: BLE001
            return None

    resolved = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(resolve_fast, c['id']): c['id'] for c in ordered_cands}
        for fut in concurrent.futures.as_completed(futs):
            tid = futs[fut]
            try:
                r = fut.result()
            except Exception:  # noqa: BLE001
                r = None
            if r and r.get('url'):
                resolved[tid] = r

    tracks = []
    for c in ordered_cands:
        r = resolved.get(c['id'])
        if not r:
            continue
        dur = int(r.get('duration') or c.get('duration') or 0)
        if dur < 45:
            continue
        is_artist = c.get('origin') == 'artist'
        reason = ('因为你喜欢 ' + c['seedArtist']) if is_artist else '汽水官方推荐 · 符合你的曲风'
        tracks.append({
            'id': c['id'],
            'source': 'qishui',
            'sourceId': c['id'],
            'title': clean_title(r.get('title')) or c['name'],
            'artist': c.get('artist') or r.get('artist') or '未知歌手',
            'album': c.get('album') or '',
            'coverUrl': c.get('cover') or r.get('coverUrl') or '',
            'duration': dur,
            'audioUrl': r['url'],
            'qualityTag': '高音质',
            'styles': ['personalized', 'similar_artist' if is_artist else 'style_match'],
            'reason': reason,
            'seedArtist': c.get('seedArtist') or '',
            'expireAt': expire_from_url(r['url'], now),
        })
        if len(tracks) >= 120:
            break
    if len(tracks) < 12:
        raise RuntimeError('personalized resolved tracks too few: %s' % len(tracks))
    extra = {
        'mode': 'personalized',
        'based_on': {
            'playlist_title': title,
            'playlist_id': playlist_id,
            'playlist_url': playlist_url,
            'seed_track_count': len(seed),
            'excluded_seed_count': len(seed),
        },
        'algorithm': '以你的汽水喜欢歌单为种子：同歌手未收藏新歌 + 汽水官方发现流中符合你曲风的歌曲，已排除歌单内全部歌曲',
    }
    return tracks, extra



# ---------------------------------------------------------------------------
# V1.0.15：按用户汽水喜欢歌单推荐的「汽水视频音乐」
# ---------------------------------------------------------------------------
def qishui_video_search_open(q, limit=8, tok=None):
    """汽水开放平台视频搜索：返回 UGC 视频音乐候选。"""
    tok = tok or qishui_token()
    p = qishui_open_common()
    p.update({
        'q': q, 'search_type': 'video', 'cursor': '0', 'search_id': str(uuid.uuid4()),
        'from_search_id': '', 'search_method': 'input', 'search_scene': 'main', 'scene_name': 'search',
    })
    j = http_json(OPEN_API + '/search/?' + urllib.parse.urlencode(p), timeout=25,
                  headers={'User-Agent': UA_OPEN, 'access-token': tok})
    out = []
    for g in ((j or {}).get('data') or {}).get('result_groups') or []:
        for it in g.get('data') or []:
            v = ((it or {}).get('entity') or {}).get('video') or {}
            b = v.get('base_info') or {}
            vid = str(b.get('vid') or '')
            if not vid:
                continue
            title = re.sub(r'\s+', ' ', str(b.get('title') or '')).strip() or '汽水音乐 · 视频'
            di = v.get('display_info') or {}
            cu = di.get('cover_url') or {}
            cover = ''
            if isinstance(cu, dict):
                urls = cu.get('urls') or []
                if urls:
                    cover = urls[0] or ''
            elif isinstance(cu, str):
                cover = cu
            tags = []
            for tg in (((di.get('card_label_info') or {}).get('video_tags')) or []):
                if tg and tg.get('name'):
                    tags.append(str(tg.get('name')))
            out.append({
                'vid': vid,
                'videoId': str(b.get('video_id') or ''),
                'title': title[:90],
                'duration': int(round(float(b.get('duration_ms') or 0) / 1000)),
                'width': int(b.get('width') or 0),
                'height': int(b.get('height') or 0),
                'cover': cover,
                'tags': tags,
            })
            if len(out) >= limit:
                return out
    return out


_VIDEO_JUNK = re.compile(r'合集|盘点|教学|教程|直播回放|新闻|广告|影视解说|游戏实况', re.I)
_VIDEO_MUSIC_TAG = re.compile(r'音乐|演唱|歌曲|翻唱|钢琴|吉他|乐器|说唱|电音|舞台|现场|舞蹈|BGM', re.I)


def build_personalized_video(now):
    """基于汽水喜欢歌单的常听歌手，从汽水官方视频搜索抓取相关视频音乐。"""
    playlist_url = PERSONALIZED_PLAYLIST_URL
    playlist_id = resolve_personalized_playlist_id(playlist_url)
    title, seed = qishui_playlist_seed(playlist_id)
    if len(seed) < 10:
        raise RuntimeError('video playlist seed too small: %s' % len(seed))

    first_seen = {}
    artist_counts = {}
    for i, t in enumerate(seed):
        for a in str(t.get('artist') or '').split(' / '):
            a = a.strip()
            if not a or a in ('未知歌手', '未知艺术家', 'Various Artists'):
                continue
            if a not in first_seen:
                first_seen[a] = i
            artist_counts[a] = artist_counts.get(a, 0) + 1
    ordered = sorted(artist_counts.items(), key=lambda kv: (-kv[1], first_seen.get(kv[0], 9999)))
    top_artists = [a for a, _ in ordered[:30]]
    print(f'personalized video seed playlist: {title!r} artists={len(top_artists)}', file=sys.stderr)

    try:
        shared_tok = qishui_token()
    except Exception:  # noqa: BLE001
        shared_tok = None

    def clean_video(v, artist):
        if not v or not v.get('vid') or not v.get('cover'):
            return None
        title_text = v.get('title') or ''
        if len(title_text) > 100 or _VIDEO_JUNK.search(title_text):
            return None
        dur = int(v.get('duration') or 0)
        if dur and (dur < 20 or dur > 420):
            return None
        tags = ' '.join(v.get('tags') or [])
        hay = (title_text + ' ' + tags)
        score = 0
        qa = _norm_text(artist)
        if qa and qa in _norm_text(title_text):
            score += 3
        if _VIDEO_MUSIC_TAG.search(hay):
            score += 2
        if score < 2:
            return None
        return {
            'vid': v['vid'], 'videoId': v.get('videoId') or '', 'title': title_text,
            'duration': dur, 'cover': v['cover'], 'tags': v.get('tags') or [],
            'seedArtist': artist, 'score': score,
        }

    artist_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(qishui_video_search_open, a, 8, shared_tok): a for a in top_artists}
        for fut in concurrent.futures.as_completed(futs):
            try:
                artist, items = futs[fut], fut.result()
            except Exception:  # noqa: BLE001
                continue
            bucket = []
            for it in items or []:
                c = clean_video(it, artist)
                if not c:
                    continue
                bucket.append(c)
                if len(bucket) >= 2:
                    break
            if bucket:
                bucket.sort(key=lambda x: -x.get('score', 0))
                artist_map[artist] = bucket

    # 按常听歌手轮换抽取，保证口味均衡
    out_tracks = []
    seen_vid = set()
    max_bucket = max([len(v) for v in artist_map.values()] or [0])
    for rnd in range(max_bucket):
        for artist in top_artists:
            bucket = artist_map.get(artist) or []
            if rnd < len(bucket):
                c = bucket[rnd]
                if c['vid'] in seen_vid:
                    continue
                seen_vid.add(c['vid'])
                video_url = 'https://www.douyin.com/aweme/v1/play/?video_id=' + urllib.parse.quote(c['vid']) + '&ratio=720p&line=0'
                out_tracks.append({
                    'id': 'vid:' + c['vid'],
                    'vid': c['vid'],
                    'source': 'qishui',
                    'sourceId': 'vid:' + c['vid'],
                    'title': c['title'],
                    'artist': '因为你喜欢 ' + c['seedArtist'],
                    'album': '',
                    'coverUrl': c['cover'],
                    'duration': c['duration'],
                    'videoUrl': video_url,
                    'isVideo': True,
                    'seedArtist': c['seedArtist'],
                    'reason': '因为你喜欢 ' + c['seedArtist'],
                    'styles': ['personalized', 'video'],
                    'expireAt': now + 6 * 3600,
                })
                if len(out_tracks) >= 36:
                    break
        if len(out_tracks) >= 36:
            break

    if len(out_tracks) < 6:
        raise RuntimeError('personalized video tracks too few: %s' % len(out_tracks))

    extra = {
        'mode': 'personalized_video',
        'based_on': {
            'playlist_title': title,
            'playlist_id': playlist_id,
            'playlist_url': playlist_url,
            'seed_track_count': len(seed),
        },
        'algorithm': '以你的汽水喜欢歌单常听歌手为种子，从汽水官方视频搜索按歌手匹配视频音乐并去重',
    }
    print(f'personalized video tracks: {len(out_tracks)}', file=sys.stderr)
    return out_tracks, extra

def main():
    now = int(time.time())
    ok = 0
    for name, path, fn in [
        ('qishui', OUT.parent / 'qishui_catalog.json', build_qishui),
        ('personalized', OUT.parent / 'personalized_feed.json', build_personalized),
        ('personalized_video', OUT.parent / 'personalized_video_feed.json', build_personalized_video),
        ('netease', OUT.parent / 'netease_feed.json', build_netease),
        ('qq', OUT.parent / 'qq_feed.json', build_qq),
    ]:
        extra = None
        try:
            res = fn(now)
            if isinstance(res, tuple):
                tracks, extra = res
            else:
                tracks = res
        except Exception as e:  # noqa: BLE001
            print(f'{name} build failed:', e, file=sys.stderr)
            tracks = []
        if tracks:
            write_feed(path, 'qishui' if name in ('personalized', 'personalized_video') else name, tracks, now, extra=extra)
            ok += 1
        else:
            print(f'{name}: no playable official tracks, keep previous file', file=sys.stderr)
    if not ok:
        sys.exit(1)


if __name__ == '__main__':
    main()
