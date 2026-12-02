#!/usr/bin/env python3
"""Save browser-collected batches and publish one article locally. No network calls."""
import argparse
import datetime as dt
import json
from pathlib import Path
import sys
from zoneinfo import ZoneInfo
import workspace as ws
import reader


def now():
    return dt.datetime.now(ZoneInfo('Asia/Singapore')).isoformat(timespec='seconds')


def session(root, relative, allow_finished=False):
    path = ws.local_file(root, relative)
    if path.name != 'progress.json' or path.parent.parent.name != 'raw':
        raise ValueError('請指定本篇 raw/收集批次/progress.json')
    data = ws.read_json(path)
    if data.get('finished') and not allow_finished:
        raise ValueError('這次快照已完成；更新內容請另開收集批次')
    if data.get('superseded_by'):
        raise ValueError(f'這次觀察已保留為歷史。請接續 {data["superseded_by"]}')
    if path.parent.parent.parent.name != data['post_id']:
        raise ValueError('進度與文章 ID 不一致')
    return path, data


def start(root, post_id, include_about=False):
    root = root.resolve()
    _, articles = ws.load_catalog(root)
    article = next((a for a in articles if a['post_id'] == post_id), None)
    if not article:
        raise ValueError('請先用 workspace.py init 建立文章，已有文章接續其 STATE')
    stamp = dt.datetime.now(ZoneInfo('Asia/Singapore')).strftime('%Y-%m-%d_%H%M%S_%f_SGT')
    path = root / 'discussions' / post_id / 'raw' / stamp / 'progress.json'
    data = {'schema_version': 1, 'post_id': post_id, 'source_url': article['source_url'], 'started_at': now(), 'timezone': 'Asia/Singapore', 'collect_about': include_about, 'batches': [], 'resume': {}, 'finished': False}
    ws.atomic_write(path, ws.dump(data))
    print(path.relative_to(root))
    return path


def add(root, relative, input_path):
    root = root.resolve()
    with ws.write_lock(root):
        return add_batch(root, relative, input_path)


def add_batch(root, relative, input_path):
    path, progress = session(root, relative)
    batch = ws.read_json(input_path)
    if str(batch.get('post_id')) != progress['post_id'] or batch.get('source_url') != progress['source_url']:
        raise ValueError('批次的文章 ID 或網址不符')
    for field in ('observed_at', 'method', 'sort'):
        ws.required_text(batch.get(field), field)
    if dt.datetime.fromisoformat(batch['observed_at']).tzinfo is None:
        raise ValueError('observed_at 須包含時區')
    if not isinstance(batch.get('comments'), list) or not isinstance(batch.get('resume'), dict):
        raise ValueError('批次須含 comments 陣列與 resume 物件')
    # Full graph validation runs after batches are merged; parents may arrive later.
    if len({c['floor'] for c in batch['comments']}) != len(batch['comments']):
        raise ValueError('同一批次有重複樓層')
    if progress['batches'] and ws.read_json(ws.local_file(root, progress['batches'][-1]['path'])) == batch:
        print('此批已保存並登記，沿用現有進度。')
        return
    index = len(progress['batches']) + 1
    target = path.parent / 'batches' / f'{index:04d}.json'
    if target.exists():
        if ws.read_json(target) != batch:
            raise ValueError(f'先前批次已保存但尚未登記。請以 {target.relative_to(root)} 作為輸入重新執行 add-batch。')
    else:
        ws.atomic_write(target, ws.dump(batch))
    progress['batches'].append({'path': str(target.relative_to(root)), 'observed_at': batch['observed_at'], 'sort': batch['sort'], 'positions': len(batch['comments'])})
    progress['resume'] = batch['resume']
    progress['updated_at'] = now()
    ws.atomic_write(path, ws.dump(progress))
    print(f'已保存第 {index} 批；接續位置：{json.dumps(progress["resume"], ensure_ascii=False)}')


def finish(root, relative, publish_partial=False):
    root = root.resolve()
    with ws.write_lock(root):
        return finish_session(root, relative, publish_partial)


def finish_session(root, relative, publish_partial):
    path, progress = session(root, relative, allow_finished=True)
    if progress.get('finished'):
        ws.local_file(root, progress['snapshot_path'])
        print(f'本次已完成；快照：{progress["snapshot_path"]}')
        return
    if not progress['batches']:
        raise ValueError('還沒有收集批次')
    comments, profiles, post, post_text, limitations = {}, {}, {}, None, []
    title, board_name = None, None
    methods = []
    last = {}
    for record in progress['batches']:
        batch = ws.read_json(ws.local_file(root, record['path']))
        if batch.get('method') and batch['method'] not in methods:
            methods.append(batch['method'])
        for c in batch['comments']:
            comments[c['floor']] = c  # Same session only; original observations remain in batches.
        profiles.update(batch.get('profiles', {}))
        post.update(batch.get('post', {}))
        if batch.get('title'):
            title = ws.required_text(batch['title'], '文章標題')
        if batch.get('board_name'):
            board_name = ws.required_text(batch['board_name'], '看板名稱')
        if 'post_text' in batch:
            post_text = batch['post_text']
        limitations.extend(batch.get('limitations', []))
        # Later evidence can resolve a limitation; immutable batches retain its history.
        limitations = [item for item in limitations if item not in batch.get('resolved_limitations', [])]
        last = batch
    if post_text is None:
        raise ValueError('尚未保存文章正文')
    completion = last.get('completion', {})
    complete = completion.get('verified') is True
    if complete:
        fields = ('unexpanded_threads', 'unread_ranges', 'pending_media')
        if progress.get('collect_about', False):
            fields += ('pending_profiles',)
        for field in fields:
            if completion.get(field) != []:
                raise ValueError(f'宣告完成前 {field} 須為空陣列；無法取得的項目請明確記錄限制')
        if completion.get('displayed_total') != len(comments):
            raise ValueError('可見總數與唯一留言位置數不符，請核對缺口或保留部分收集')
        handles = {c.get('author', {}).get('handle', '').lstrip('@') for c in comments.values() if c.get('author') and c['author'].get('handle')}
        if post.get('author') and post['author'].get('handle'):
            handles.add(post['author']['handle'].lstrip('@'))
        if progress.get('collect_about', False) and handles - profiles.keys():
            raise ValueError('尚有卡稱未保存 About 或無法取得原因：' + '、'.join(sorted(handles - profiles.keys())))
    elif not publish_partial:
        raise ValueError('尚未完成核對，已保留分批進度；若要先閱讀部分內容，可明確使用 --publish-partial')
    _, articles = ws.load_catalog(root)
    article = next(a for a in articles if a['post_id'] == progress['post_id'])
    article = dict(article)
    if title:
        article['title'] = title
    if board_name:
        article['board_name'] = board_name
    target = path.parent / 'snapshot.json'
    snapshot_path = target.relative_to(root).as_posix()
    saved = ws.read_json(target) if target.exists() else None
    data = {'schema_version': 1, 'post_id': article['post_id'], 'source_url': article['source_url'], 'title': article['title'], 'collected_date': progress['started_at'][:10], 'collected_at': progress['started_at'], 'collection_ended_at': now(), 'timezone': 'Asia/Singapore', 'method': '；'.join(methods) or '分批讀取可見頁面；各批方法與排序見 batches', 'post_text': post_text, 'post': post, 'profiles': profiles, 'comments': sorted(comments.values(), key=lambda c: [int(x) for x in c['floor'][1:].split('-')]), 'complete': complete, 'coverage': {'displayed_total': completion.get('displayed_total'), 'positions': len(comments), 'readable': sum(c['status']=='readable' for c in comments.values()), 'deleted': [c['floor'] for c in comments.values() if c['status']=='deleted'], 'verification': completion}, 'batches': progress['batches'], 'limitations': list(dict.fromkeys(limitations)) + ([] if complete else ['部分收集；尚未讀到的範圍見 progress.json 與各批 resume。'])}
    if saved is not None:
        # Preserve earlier immutable snapshot metadata when resuming a finish.
        data['method'] = saved.get('method', data['method'])
        data['collection_ended_at'] = saved['collection_ended_at']
        if title is None:
            data['title'] = saved['title']
        if saved != data:
            raise ValueError('現有快照與批次內容不符。請保留既有檔案並核對進度與批次。')

    coverage = f'{"已核對可見範圍" if complete else "部分收集"}；{len(comments)} 個唯一留言位置；共 {len(progress["batches"])} 批。'
    registered = any(Path(record['path']).as_posix() == snapshot_path for record in article['snapshots'])
    if not registered:
        register_snapshot(root, article, target, snapshot_path, data, saved, coverage)
    ws.rebuild(root)
    # A retry after an interrupted handoff keeps the original snapshot and record.
    state = root / 'discussions' / article['post_id'] / 'STATE.md'
    current = state.read_text(encoding='utf-8')
    reference = f'- 快照：`{snapshot_path}`'
    if reference not in current:
        ws.atomic_write(state, current + f'\n## 分批上架紀錄 {now()}\n- {coverage}\n{reference}；本機網站已重建，目前閱讀版以 article.json 為準。\n- 接續位置：{json.dumps(progress["resume"], ensure_ascii=False)}\n- 收集限制見快照與各批資料。\n')
    progress.update({'finished': True, 'snapshot_path': snapshot_path, 'finished_at': now()})
    ws.atomic_write(path, ws.dump(progress))
    print(f'本機快照已登記：{data["title"]}；{coverage}')


def register_snapshot(root, article, target, snapshot_path, data, saved, coverage):
    # Validate before changing the shared manifest. Remove no previous sources.
    candidate = dict(article)
    validation = target.parent / '.snapshot-validation.json'
    try:
        ws.atomic_write(validation, ws.dump(data))
        candidate['reader'] = {'published': True, 'source_path': validation.relative_to(root).as_posix()}
        if article.get('reader', {}).get('analysis_path'):
            candidate['reader']['analysis_path'] = article['reader']['analysis_path']
        reader.normalize(root, candidate)
    finally:
        validation.unlink(missing_ok=True)
    if saved is None:
        ws.atomic_write(target, ws.dump(data))
    candidate['reader']['source_path'] = snapshot_path
    candidate['snapshots'] = [*article['snapshots'], {'collected_on': data['collected_date'], 'timezone': 'Asia/Singapore', 'path': snapshot_path, 'coverage': coverage}]
    candidate['status'] = '可閱讀' if data['complete'] else '整理中'
    candidate['updated_on'] = now()[:10]
    if not any(a['role']=='reader' for a in candidate['artifacts']):
        candidate['artifacts'] = [*article['artifacts'], {'role':'reader', 'path':'index.html'}]
    ws.atomic_write(root / 'discussions' / article['post_id'] / 'article.json', ws.dump(candidate))


def supersede(root, previous, replacement):
    with ws.write_lock(root):
        old_path, old = session(root, previous)
        new_path, new = session(root, replacement, allow_finished=True)
        if old['post_id'] != new['post_id'] or not new['batches'] or new['started_at'] <= old['started_at']:
            raise ValueError('替代進度須是同篇較新的觀察，且已保存至少一批')
        old['superseded_by'] = new_path.relative_to(root).as_posix()
        old['superseded_at'] = now()
        ws.atomic_write(old_path, ws.dump(old))
        print(f'已保留舊觀察。請從 {old["superseded_by"]} 接續。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ws.ROOT)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('start'); p.add_argument('post_id'); p.add_argument('--include-about', action='store_true', help='僅在使用者要求 About 時啟用')
    p = sub.add_parser('add-batch'); p.add_argument('progress'); p.add_argument('input', type=Path)
    p = sub.add_parser('finish'); p.add_argument('progress'); p.add_argument('--publish-partial', action='store_true')
    p = sub.add_parser('supersede'); p.add_argument('previous'); p.add_argument('replacement')
    args = parser.parse_args()
    try:
        if args.command=='start': start(args.root.resolve(), args.post_id, args.include_about)
        elif args.command=='add-batch': add(args.root.resolve(), args.progress, args.input)
        elif args.command=='supersede': supersede(args.root.resolve(), args.previous, args.replacement)
        else: finish(args.root.resolve(), args.progress, args.publish_partial)
    except (ValueError, KeyError, TypeError, OSError, StopIteration) as error:
        print(f'錯誤：{error}', file=sys.stderr)
        return 1
    return 0


if __name__=='__main__':
    sys.exit(main())
