#!/usr/bin/env python3
"""Build the private, file:// compatible reader from registered snapshots. No network."""
import argparse
import copy
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
import workspace as ws


def js(value):
    # Data is executable only as a literal, including when opened from file://.
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')


def normalize(root, article):
    config = article.get('reader')
    if not config or not config.get('published', False):
        return None
    source = ws.read_json(ws.local_file(root, config['source_path']))
    if source.get('source_url') != article['source_url']:
        raise ValueError(f"{article['post_id']}：閱讀資料的來源網址不符")
    if not isinstance(source.get('post_text'), str) or not isinstance(source.get('comments'), list):
        raise ValueError('閱讀來源須含 post_text 與 comments')
    comments = copy.deepcopy(source['comments'])
    floors = set()
    for c in comments:
        floor = c.get('floor', '')
        if not re.fullmatch(r'B[1-9]\d*(?:-[1-9]\d*)?', floor) or floor in floors:
            raise ValueError(f'無效或重複樓層：{floor}')
        floors.add(floor)
        if c.get('status') not in ('readable', 'deleted', 'unavailable'):
            raise ValueError(f'{floor}：未知讀取狀態')
        if not isinstance(c.get('text'), str):
            raise ValueError(f'{floor}：text 須為字串')
        likes = c.get('likes')
        if likes is not None and (type(likes) is not int or likes < 0):
            raise ValueError(f'{floor}：likes 須為非負整數或 null')
        c.setdefault('date_iso', None)
        c.setdefault('edited', None)
        c.setdefault('edit_history', None)
        c.setdefault('author', {'label': c.get('author_label'), 'kind': 'unknown', 'handle': None, 'profile_url': None})
        c.setdefault('is_op', (c.get('author') or {}).get('is_original_poster') is True)
        if 'reply_references' not in c and isinstance(c.get('references'), list):
            c['reply_references'] = list(dict.fromkeys(c['references']))
    parents = {c['floor']: c.get('parent') for c in comments}
    for floor, parent in parents.items():
        if parent and parent not in floors:
            raise ValueError(f'{floor}：父層 {parent} 不存在；請保存無法讀取佔位')
        seen = {floor}
        while parent:
            if parent in seen:
                raise ValueError(f'{floor}：回覆串形成循環')
            seen.add(parent)
            parent = parents[parent]
    metadata_paths = ([config['metadata_path']] if config.get('metadata_path') else []) + config.get('metadata_paths', [])
    supplements = [ws.read_json(ws.local_file(root, path)) for path in metadata_paths]
    supplement = {}
    for item in supplements:
        for field in ('post', 'profiles', 'comment_authors', 'comment_metadata'):
            supplement.setdefault(field, {}).update(item.get(field, {}))
        for field in ('observed_at', 'timezone', 'method'):
            if item.get(field):
                supplement[field] = item[field]
    supplement['coverage'] = '；'.join(s.get('coverage', '') for s in supplements)
    supplement['limitations'] = list(dict.fromkeys(t for s in supplements for t in s.get('limitations', [])))
    for key in ('comment_authors', 'comment_metadata'):
        for floor, fields in supplement.get(key, {}).items():
            if floor not in floors:
                raise ValueError(f'補充資料指向不存在樓層：{floor}')
            c = next(c for c in comments if c['floor'] == floor)
            if key == 'comment_authors':
                c['author'] = fields
            else:
                if set(fields) - {'edited', 'edit_history', 'observed_at', 'date_iso'}:
                    raise ValueError(f'{floor}：補充欄位不可覆寫留言原文或計數')
                c.update(fields)
    analyses = {}
    analysis_metadata = {}
    if config.get('analysis_path'):
        a = ws.read_json(ws.local_file(root, config['analysis_path']))
        if a.get('source_url') != article['source_url']:
            raise ValueError('分析來源網址不符')
        analysis_metadata = {key: a.get(key) for key in ('analysis_date', 'verification_scope') if a.get(key)}
        analyses = {c['floor']: c for c in a.get('comments', [])}
    for c in comments:
        a = analyses.get(c['floor'], {})
        # Prevent attaching old analysis to changed text after a fresh collection.
        if a and a.get('text') == c['text']:
            c['analysis'] = {k: a.get(k) for k in ('category', 'substantive_paraphrase', 'analysis_note', 'included_in_argument_analysis', 'reply_references')}
        else:
            c['analysis'] = None
        c.pop('raw_content_ax', None)  # Original evidence remains in the source file.
    post = {'author': None, 'date_display': None, 'date_iso': None, 'hashtags': None,
            'views_display': None, 'likes': None, 'edited': None, 'edit_history': None}
    post.update(source.get('post', {}))
    post.update(supplement.get('post', {}))
    post['text'] = source['post_text'].replace('\\n', '\n')
    for record in [post, *comments]:
        for media in record.get('media', []):
            if isinstance(media, dict) and media.get('local_path'):
                ws.local_file(root, media['local_path'])
    profiles = copy.deepcopy(source.get('profiles', {}))
    profiles.update(supplement.get('profiles', {}))
    for profile in profiles.values():
        if not isinstance(profile, dict) or not profile.get('source_url') or not profile.get('observed_at'):
            raise ValueError('About 資料須附來源與觀察時間')
    paths = list(dict.fromkeys([config['source_path'], config.get('analysis_path'), *metadata_paths]))
    artifacts = [a for a in article['artifacts'] if a['role'] in ('report', 'comment_table', 'structured_analysis')]
    return {'post_id': article['post_id'], 'title': article['title'], 'source_url': article['source_url'],
            'post': post, 'comments': comments, 'profiles': profiles,
            'collection': {k: source.get(k) for k in ('collected_at', 'collection_ended_at', 'collected_date', 'timezone', 'method', 'coverage', 'limitations', 'batches', 'complete')},
            'supplement': {k: supplement.get(k) for k in ('observed_at', 'timezone', 'method', 'coverage', 'limitations')},
            'artifacts': artifacts, 'analysis_metadata': analysis_metadata, 'source_paths': [p for p in paths if p]}


def load_essence(root, published_floors):
    """Check source links against the same published snapshots the reader uses."""
    topics = []
    for path in sorted((root / 'topics/notes/essence').glob('*.json')):
        filename = path.relative_to(root).as_posix()
        try:
            topic = ws.read_json(ws.local_file(root, filename))
            if topic['id'] != path.stem or not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', path.stem):
                raise ValueError('主題 ID 須與檔名一致，僅使用小寫英數及段間連字號')
            ws.valid_date(topic['updated'])
            for field in ('title', 'intro'):
                ws.required_text(topic[field], field)
            sections = []
            if not isinstance(topic['sections'], list) or not topic['sections']:
                raise ValueError('主題須包含至少一個段落')
            for section in topic['sections']:
                title = ws.required_text(section['title'], '段落標題')
                columns = None
                if 'columns' in section:
                    if not isinstance(section['columns'], list) or len(section['columns']) < 2:
                        raise ValueError(f'{title} 的表格須有至少兩欄')
                    columns = [ws.required_text(column, f'{title} 欄名') for column in section['columns']]
                items = []
                if not isinstance(section['items'], list) or not section['items']:
                    raise ValueError(f'{title} 須包含至少一筆內容')
                for item in section['items']:
                    if columns is None:
                        content = {'text': ws.required_text(item['text'], f'{title} 內容')}
                    else:
                        cells = item['cells']
                        if not isinstance(cells, list) or len(cells) != len(columns):
                            raise ValueError(f'{title} 的表格列須與欄名數量一致')
                        content = {'cells': [ws.required_text(cell, f'{title} 儲存格') for cell in cells]}
                    for field in ('title', 'confidence', 'clarity', 'limits'):
                        if field in item:
                            content[field] = ws.required_text(item[field], field)
                    if not isinstance(item['sources'], list) or not item['sources']:
                        raise ValueError(f'{title} 的每筆內容須附來源')
                    sources = []
                    for source in item['sources']:
                        label = ws.required_text(source['label'], '來源名稱')
                        if 'article_id' in source:
                            article_id = ws.required_text(source['article_id'], '來源文章 ID')
                            if 'url' in source or article_id not in published_floors:
                                raise ValueError(f'{label} 須指向已上架的文章：{article_id}')
                            entry = {'label': label, 'article_id': article_id}
                            if 'floor' in source:
                                floor = ws.required_text(source['floor'], '來源樓層')
                                if floor not in published_floors[article_id]:
                                    raise ValueError(f'{label} 指向不存在的樓層：{article_id}/{floor}')
                                entry['floor'] = floor
                        else:
                            url = ws.required_text(source['url'], '外部來源網址')
                            parsed = urlsplit(url)
                            if 'floor' in source or parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None or re.search(r'\s', url):
                                raise ValueError(f'{label} 的外部來源須為完整 HTTPS 網址')
                            entry = {'label': label, 'url': url}
                        sources.append(entry)
                    items.append(content | {'sources': sources})
                section_data = {'title': title, 'items': items}
                if columns is not None:
                    section_data['columns'] = columns
                sections.append(section_data)
            topics.append({field: topic[field] for field in ('id', 'title', 'updated', 'intro')} | {'sections': sections})
        except (ValueError, KeyError, OSError, TypeError) as error:
            raise ValueError(f'{filename}：{error}') from error
    return sorted(topics, key=lambda topic: (topic['updated'], topic['id']), reverse=True)


def generate(root):
    topics, articles = ws.load_catalog(root)
    boards = ws.load_boards(root, articles)
    files = {}
    entries = []
    published_floors = {}
    for article in articles:
        data = normalize(root, article)
        if data is None:
            continue
        published_floors[article['post_id']] = {comment['floor'] for comment in data['comments']}
        path = f"web/data/{article['post_id']}.js"
        files[path] = f'window.DiscussionData.register({js(data)});\n'
        entries.append({k: article[k] for k in ('post_id', 'title', 'source_url', 'board', 'status', 'topics', 'updated_on', 'summary')} | {
            'data_path': path, 'slots': len(data['comments']),
            'readable': sum(c['status'] == 'readable' for c in data['comments']),
            'deleted': sum(c['status'] == 'deleted' for c in data['comments']),
            'post_date': data['post'].get('date_display'), 'post_date_iso': data['post'].get('date_iso'),
            'likes': data['post'].get('likes'), 'views': data['post'].get('views_display'),
            'collected_date': data['collection'].get('collected_date'),
            'hashtags': data['post'].get('hashtags'), 'board_name': boards[article['board']]['name'],
            'board_categories': article.get('board_categories', [])})
    catalog = {"schema_version": 1, "topics": list(topics.values()), "boards": list(boards.values()),
               "articles": entries, "essence": load_essence(root, published_floors)}
    files['web/data/catalog.js'] = f'window.READER_CATALOG={js(catalog)};\n'
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ws.ROOT)
    parser.add_argument('command', choices=('build', 'check'))
    args = parser.parse_args()
    root = args.root.resolve()
    try:
        if args.command == 'build':
            with ws.write_lock(root):
                files = generate(root)
                for path, content in files.items():
                    ws.atomic_write(root / path, content)
            print(f'閱讀網站已更新：{len(files)-1} 篇；直接開啟 index.html。')
        else:
            files = generate(root)
            stale = [p for p, content in files.items() if not (root / p).is_file() or (root / p).read_text(encoding='utf-8') != content]
            if stale:
                raise ValueError('閱讀網站資料過期，請執行 reader.py build：' + '、'.join(stale))
            for path in ('index.html', 'web/app.js', 'web/style.css'):
                ws.local_file(root, path)
            print(f'閱讀資料檢查通過：{len(files)-1} 篇，樓層、父層、來源與網站資料一致。')
    except (ValueError, KeyError, OSError, TypeError) as error:
        print(f'錯誤：{error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
