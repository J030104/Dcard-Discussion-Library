#!/usr/bin/env python3
"""Import rendered Microsoft Edge observations as append-only local Dcard batches."""
import argparse
import copy
import datetime as dt
import hashlib
import re
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import collection
import workspace as ws

MEDIA_LIMIT = '部分媒體只保存頁面可見的 URL；未保存本機檔或核對其完整內容。'
HISTORY_LIMIT = '部分內容有編輯標記，未取得其歷次版本。'


def observation_time(value):
    timestamp = dt.datetime.fromisoformat(ws.required_text(value, 'observed_at'))
    if timestamp.utcoffset() is None:
        raise ValueError('observed_at 須包含時區')
    return timestamp


def capture_batch(capture):
    if capture.get('schema_version') != 1:
        raise ValueError('不支援的 Edge 收集格式')
    post_id, _, source = ws.parse_url(capture['source_url'])
    if post_id != capture['post_id']:
        raise ValueError('Edge 收集的文章 ID 與網址不符')
    for field in ('title', 'board_name', 'post_text', 'sort', 'method'):
        ws.required_text(capture[field], field)
    observation_time(capture['observed_at'])
    displayed_total = capture['displayed_total']
    if displayed_total is not None and (type(displayed_total) is not int or displayed_total < 0):
        raise ValueError('displayed_total 須為非負整數或 null')
    pending = capture['pending']
    comments = capture['comments']
    verified_ui = capture.get('verified_ui', False)
    if type(verified_ui) is not bool or not isinstance(pending, list) or not isinstance(comments, list):
        raise ValueError('verified_ui 須為布林值，pending 與 comments 須為陣列')
    floors = set()
    for comment in comments:
        floor = comment['floor']
        if not re.fullmatch(r'B[1-9]\d*(?:-[1-9]\d*)?', floor) or floor in floors:
            raise ValueError(f'無效或重複樓層：{floor}')
        floors.add(floor)
        if comment.get('parent') != (floor.split('-')[0] if '-' in floor else None):
            raise ValueError(f'{floor}：回覆父層與可見樓層不符')
        if comment['status'] not in ('readable', 'deleted', 'unavailable') or not isinstance(comment['text'], str):
            raise ValueError(f'{floor}：無效的狀態或正文')
        likes = comment.get('likes')
        if likes is not None and (type(likes) is not int or likes < 0):
            raise ValueError(f'{floor}：likes 須為非負整數或 null')
    pending_media = capture.get('pending_media', [])
    limitations = capture.get('limitations', [])
    if not isinstance(pending_media, list) or not isinstance(limitations, list):
        raise ValueError('pending_media 與 limitations 須為陣列')
    complete = verified_ui and not pending and not pending_media and displayed_total == len(floors)
    if complete and any(c.get('parent') and c['parent'] not in floors for c in comments):
        raise ValueError('核對完成的觀察仍缺少可見父層')
    unread_ranges = [] if complete else [f'本批可見 {len(floors)} 個樓層，頁面總數 {displayed_total if displayed_total is not None else "未知"}，尚待核對未展開／未讀範圍。']
    reason = capture.get('reason') or ('已核對可見樓層與回覆控制' if complete else '尚未核對完成')
    post = capture['post']
    if not isinstance(post, dict):
        raise ValueError('post 須為物件')
    limitations = [*limitations, '本批僅記錄 Edge 當時可見結果；About 選填未收集。']
    digest = hashlib.sha256(ws.dump(capture).encode()).hexdigest()
    batch = {**copy.deepcopy(capture), 'source_url': source, 'profiles': {}, 'limitations': limitations,
             'edge_capture_sha256': digest,
             'resume': {'last_floor': comments[-1]['floor'] if comments else None,
                        'expanded_threads': sorted({c['parent'] for c in comments if c.get('parent')}),
                        'pending_threads': pending, 'pending_profiles': [], 'pending_media': pending_media,
                        'unread_ranges': unread_ranges, 'reason': reason},
             'completion': {'verified': complete, 'displayed_total': displayed_total,
                            'unexpanded_threads': pending, 'unread_ranges': unread_ranges,
                            'pending_profiles': [], 'pending_media': pending_media}}
    return batch, floors


def image_suffix(path, content):
    suffix = path.suffix.lower()
    signatures = {'.jpg': b'\xff\xd8\xff', '.jpeg': b'\xff\xd8\xff',
                  '.png': b'\x89PNG\r\n\x1a\n', '.gif': (b'GIF87a', b'GIF89a')}
    if suffix in signatures and content.startswith(signatures[suffix]):
        return '.jpg' if suffix == '.jpeg' else suffix
    if suffix == '.webp' and content[:4] == b'RIFF' and content[8:12] == b'WEBP':
        return suffix
    if suffix == '.avif' and content[4:8] == b'ftyp' and content[8:12] in (b'avif', b'avis'):
        return suffix
    raise ValueError('圖片內容與支援的檔案副檔名不符')


def save_media(root, session, batch, previous):
    downloads = (Path.home() / 'Downloads').resolve()
    seen = {m['url']: m['local_path'] for old in previous for c in [old.get('post', {}), *old['comments']]
            for m in c.get('media', []) if m.get('url') and m.get('local_path')}
    has_missing_media = False
    has_missing_history = False
    for record in [batch['post'], *batch['comments']]:
        history = record.get('edit_history')
        if record.get('edited') is True and not (isinstance(history, dict) and history.get('versions')):
            has_missing_history = True
        for media in record.get('media', []):
            raw_path = media.pop('download_path', None)
            url = media.get('url')
            media['local_path'] = seen.get(url)
            if raw_path and not media['local_path']:
                try:
                    origin = urlsplit(url or '')
                    path = Path(raw_path).resolve(strict=True)
                    if origin.scheme != 'https' or not origin.hostname or origin.username is not None:
                        raise ValueError('圖片來源須為 HTTPS 網址')
                    if path.parent != downloads or not path.is_file():
                        raise ValueError('圖片須為 Edge 下載目錄中的一般檔案')
                    content = path.read_bytes()
                    suffix = image_suffix(path, content)
                    filename = hashlib.sha256(content).hexdigest() + suffix
                    target = session / 'media' / filename
                    target.parent.mkdir(exist_ok=True)
                    if not target.exists():
                        with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
                            staged = Path(scratch) / filename
                            staged.write_bytes(content)
                            staged.rename(target)
                    media['local_path'] = str(target.relative_to(root))
                    seen[url] = media['local_path']
                except (OSError, ValueError) as error:
                    media['status'] = '下載檔無法匯入，僅保存來源'
                    media['reason'] = error.strerror if isinstance(error, OSError) else str(error)
            if media['local_path']:
                media['status'] = '已保存本機檔'
            elif url:
                has_missing_media = True
    for unresolved, limit in ((has_missing_media, MEDIA_LIMIT), (has_missing_history, HISTORY_LIMIT)):
        if unresolved:
            batch['limitations'].append(limit)
        elif batch['completion']['verified']:
            batch.setdefault('resolved_limitations', []).append(limit)


def select_progress(root, post_id, digest):
    active = []
    for path in sorted((root / 'discussions' / post_id / 'raw').glob('*/progress.json')):
        progress = ws.read_json(path)
        batches = [ws.read_json(ws.local_file(root, record['path'])) for record in progress['batches']]
        for batch in batches:
            if batch.get('edge_capture_sha256') == digest:
                return path, progress, batches, True
        if not progress['finished'] and not progress.get('superseded_by'):
            active.append((path, progress, batches))
    if len(active) > 1:
        raise ValueError(f'{post_id} 有多份未完成的進度，請先核對 STATE')
    return (*active[0], False) if active else (None, None, [], False)


def record_incomplete(root, post_id, relative, batch):
    state = root / 'discussions' / post_id / 'STATE.md'
    saved = state.read_text(encoding='utf-8')
    heading = f'## Edge 收集批次 {batch["observed_at"]}'
    if heading not in saved:
        cursor = batch['resume']
        ws.atomic_write(state, saved + f'\n{heading}\n- 進度 `{relative}`。\n'
                        f'- 本批 {len(batch["comments"])} 個可見樓層，最後出現 {cursor["last_floor"] or "未知"}。'
                        f'尚待展開 {len(cursor["pending_threads"])} 個控制。{cursor["reason"]}。\n')


def promotes_verification(batch, previous):
    if not batch['completion']['verified'] or previous['completion']['verified']:
        return False
    if batch['displayed_total'] != previous['displayed_total'] or batch['post_text'] != previous['post_text']:
        return False
    fields = ('floor', 'status', 'text', 'parent')
    observed = {tuple(comment.get(field) for field in fields) for comment in batch['comments']}
    prior = {tuple(comment.get(field) for field in fields) for comment in previous['comments']}
    return observed == prior


def import_capture(root, capture, tags, refresh):
    root = root.resolve()
    batch, floors = capture_batch(capture)
    with ws.write_lock(root):
        return import_batch(root, batch, floors, tags, refresh)


def import_batch(root, batch, floors, tags, refresh):
    post_id = batch['post_id']
    topics, articles = ws.load_catalog(root)
    if set(tags) - topics.keys():
        raise ValueError('請先在 catalog/topics.json 定義指定的主題')
    article = next((a for a in articles if a['post_id'] == post_id), None)
    path, progress, batches, saved = select_progress(root, post_id, batch['edge_capture_sha256'])
    if progress and progress['finished']:
        print(f'{post_id} 此批已保存並完成')
        return
    if progress and progress.get('superseded_by'):
        print(f'{post_id} 此批已保存於歷史觀察，請接續 {progress["superseded_by"]}')
        return
    if article and ws.parse_url(article['source_url'])[2] != batch['source_url']:
        raise ValueError(f'{post_id} 已登錄的網址與 Edge 收集不符')
    if article and article.get('reader', {}).get('published') and not refresh and not saved:
        print(f'{post_id} 已有上架快照，沿用既有資料')
        return
    if progress and (progress['collect_about'] or any('edge_capture_sha256' not in b for b in batches)):
        raise ValueError(f'{post_id} 有不同方式的未完成收集，請先核對 STATE')
    if batches and not saved:
        latest = batches[-1]
        timestamp = observation_time(batch['observed_at'])
        previous_time = observation_time(latest['observed_at'])
        if batch['sort'] != latest['sort'] or timestamp < previous_time or (timestamp == previous_time and not promotes_verification(batch, latest)):
            raise ValueError(f'{post_id} 的排序或觀察時間與現有進度不一致')
    if saved and batch['edge_capture_sha256'] != batches[-1]['edge_capture_sha256']:
        print(f'{post_id} 此批已保存，另有更新進度')
        return
    if batch['completion']['verified'] and any(c['floor'] not in floors for b in batches for c in b['comments']):
        raise ValueError(f'{post_id} 的核對批次缺少前批樓層，請確認平台內容是否已變動')
    if not article:
        ws.init_article(root, argparse.Namespace(url=batch['source_url'], title=batch['title'], topics=tags))
    elif any(tag not in article['topics'] for tag in tags):
        article['topics'] = list(dict.fromkeys([*article['topics'], *tags]))
        article['updated_on'] = ws.today()
        ws.atomic_write(root / 'discussions' / post_id / 'article.json', ws.dump(article))
        ws.rebuild(root)
    path = path or collection.start(root, post_id)
    relative = str(path.relative_to(root))
    if not saved:
        # The canonical comparison above accepts existing manifests with a query or alternate host.
        if article:
            batch['source_url'] = article['source_url']
        save_media(root, path.parent, batch, batches)
        with tempfile.TemporaryDirectory() as scratch:
            batch_path = Path(scratch) / 'batch.json'
            batch_path.write_text(ws.dump(batch), encoding='utf-8')
            collection.add_batch(root, relative, batch_path)
    if batch['completion']['verified']:
        collection.finish_session(root, relative, publish_partial=False)
    else:
        record_incomplete(root, post_id, relative, batch)
        manifest = root / 'discussions' / post_id / 'article.json'
        current = ws.read_json(manifest)
        if current['status'] == '待收集':
            current.update(status='整理中', updated_on=ws.today())
            ws.atomic_write(manifest, ws.dump(current))
            ws.rebuild(root)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ws.ROOT)
    parser.add_argument('--topic', action='append', default=[])
    parser.add_argument('--refresh', action='store_true', help='以新批次更新已有的文章快照')
    parser.add_argument('capture', type=Path, nargs='+')
    args = parser.parse_args()
    try:
        captures = [ws.read_json(path) for path in args.capture]
        for capture in sorted(captures, key=lambda item: (observation_time(item['observed_at']), item.get('verified_ui') is True)):
            import_capture(args.root.resolve(), capture, args.topic, args.refresh)
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f'錯誤：{error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
