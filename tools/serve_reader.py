#!/usr/bin/env python3
"""Loopback reader and local category editor. No directory listing or outside files."""
import argparse
import datetime as dt
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import unquote, urlsplit
import uuid
from zoneinfo import ZoneInfo
import workspace as ws

ROOT = Path(__file__).resolve().parents[1]


def classify(root, data):
    with ws.write_lock(root):
        return update_classification(root, data)


def update_classification(root, data):
    """Edit only local classification metadata; preserve a restoration copy."""
    _, articles = ws.load_catalog(root)
    boards = ws.load_boards(root, articles)
    board_id = data.get('board')
    if board_id not in boards:
        raise ValueError('找不到這個 Dcard 看板')
    board = boards[board_id]
    categories = board.setdefault('categories', [])
    action = data.get('action')
    changed = []
    if action in ('create_category', 'rename_category'):
        name = data.get('name')
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 40:
            raise ValueError('分類名稱請使用 1–40 個字')
        name = name.strip()
        if any(c['name'] == name and c['id'] != data.get('id') for c in categories):
            raise ValueError('這個看板已經有同名分類')
        if action == 'create_category':
            categories.append({'id': 'custom-' + uuid.uuid4().hex[:12], 'name': name})
        else:
            category = next((c for c in categories if c['id'] == data.get('id')), None)
            if not category:
                raise ValueError('找不到這個子分類')
            category['name'] = name
    elif action == 'delete_category':
        cid = data.get('id')
        if not any(c['id'] == cid for c in categories):
            raise ValueError('找不到這個子分類')
        board['categories'] = [c for c in categories if c['id'] != cid]
        for article in articles:
            if article['board'] == board_id and cid in article.get('board_categories', []):
                candidate = dict(article)
                candidate['board_categories'] = [c for c in article['board_categories'] if c != cid]
                changed.append(candidate)
    elif action == 'assign_article':
        article = next((a for a in articles if a['post_id'] == data.get('post_id') and a['board'] == board_id), None)
        selected = data.get('categories')
        if article is None or not isinstance(selected, list) or not all(isinstance(c, str) for c in selected) or len(selected) != len(set(selected)):
            raise ValueError('文章或分類清單不符')
        if set(selected) - {c['id'] for c in categories}:
            raise ValueError('只能使用這個看板的子分類')
        changed.append(article | {'board_categories': selected})
    else:
        raise ValueError('不支援的分類操作')
    timestamp = dt.datetime.now(ZoneInfo('Asia/Singapore')).strftime('%Y-%m-%d_%H%M%S_%f_SGT')
    backup = root / 'catalog/history' / timestamp
    if (root / 'catalog/boards.json').is_file():
        ws.atomic_write(backup / 'boards.json', (root / 'catalog/boards.json').read_text(encoding='utf-8'))
    for article in changed:
        path = root / f'discussions/{article["post_id"]}/article.json'
        ws.atomic_write(backup / f'{article["post_id"]}.json', path.read_text(encoding='utf-8'))
    ws.atomic_write(root / 'catalog/boards.json', ws.dump({'schema_version': 1, 'boards': list(boards.values())}))
    for article in changed:
        article['updated_on'] = ws.today()
        ws.atomic_write(root / f'discussions/{article["post_id"]}/article.json', ws.dump(article))
    ws.rebuild(root)
    for article in changed:
        path = root / f'discussions/{article["post_id"]}/STATE.md'
        ws.atomic_write(path, path.read_text(encoding='utf-8') + f'\n- {ws.today()} 網站分類調整：{board["name"]}，子分類 ID {json.dumps(article["board_categories"], ensure_ascii=False)}；原設定備份於 `{backup.relative_to(root)}`。\n')
    _, refreshed = ws.load_catalog(root)
    return {'boards': list(boards.values()), 'articles': [{'post_id': a['post_id'], 'board_categories': a.get('board_categories', [])} for a in refreshed]}


class ReaderHandler(SimpleHTTPRequestHandler):
    def list_directory(self, path):
        self.send_error(404)

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        if path == '/':
            self.path = '/index.html'
            path = '/index.html'
        parts = Path(path.lstrip('/')).parts
        resolved = (ROOT / path.lstrip('/')).resolve()
        if not resolved.is_relative_to(ROOT) or any(part.startswith('.') for part in parts) or not (path in {'/index.html', '/templates/essence.json'} or parts and parts[0] in {'web', 'outputs', 'docs', 'discussions', 'work', 'demo'}):
            self.send_error(404)
            return
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def do_POST(self):
        allowed = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
        origin = urlsplit(self.headers.get('Origin', ''))
        if self.path != '/api/classification' or self.headers.get('Host') not in allowed or origin.scheme != 'http' or origin.netloc not in allowed:
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 32768:
                raise ValueError('分類資料長度不符')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError('分類資料須為物件')
            result = classify(ROOT, payload)
            body = json.dumps(result, ensure_ascii=False).encode()
            self.send_response(200)
        except (ValueError, KeyError, TypeError, OSError) as error:
            body = json.dumps({'error': str(error)}, ensure_ascii=False).encode()
            self.send_response(400)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(ReaderHandler, directory=str(ROOT)))
    print(f'本機閱讀庫：http://127.0.0.1:{args.port}（Ctrl+C 關閉）', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
