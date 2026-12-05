#!/usr/bin/env python3
"""Run the local checks and exercise the workflow with synthetic content."""
import argparse
from collections import defaultdict
from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
SHARED_FILES = (
    'index.html', 'web/app.js', 'web/style.css',
    'web/assets/crawwl-logo.svg', 'web/assets/crawwl-favicon.svg', 'web/assets/favicon-32.png',
    'tools/test_public_demo.py', 'tools/prepare_reader_export.mjs',
    'templates/article.md', 'templates/collection-batch.json', 'templates/essence.json',
    'templates/state.md', 'templates/viewpoint.md',
    'tools/collection.py', 'tools/import_edge_capture.py', 'tools/reader.py',
    'tools/review_workflow.py', 'tools/serve_reader.py', 'tools/test_comment_paging.cjs',
    'tools/test_reader.py', 'tools/workspace.py',
    'tools/check_publication.py', 'tools/test_publication.py',
)
TEMPLATE_FILES = set(SHARED_FILES) | {
    '.gitignore', '.github/workflows/workflow-check.yml', 'AGENTS.md', 'README.md',
    'catalog/boards.json', 'catalog/topics.json', 'discussions/README.md', 'topics/README.md',
    'docs/收集與上架流程.md', 'docs/工作流檢視.md',
    'demo/index.html', 'demo/app.js', 'demo/style.css', 'demo/data.js',
    'docs/DEMO_SOURCE.md', 'docs/DEPLOYMENT.md', 'docs/screenshots/reader.jpg', 'docs/screenshots/analysis.jpg',
    'demo/report.html',
}


def run(*args, cwd=ROOT, **options):
    return subprocess.run(args, cwd=cwd, check=True, env={**os.environ, 'PYTHONUTF8': '1'}, **options)


def shared_content(name):
    content = (ROOT / name).read_bytes()
    if name == 'index.html':
        # The local owner's older report is outside the reusable template.
        content = content.replace(
            '<noscript>這個本機閱讀庫需要啟用 JavaScript；仍可閱讀 <a href="outputs/Dcard_留言與論點分析.html">既有分析報告</a>。</noscript>'.encode(),
            '<noscript>請啟用 JavaScript 以使用閱讀庫。</noscript>'.encode(),
        )
    return content


def check_template(root, compare, sync=False):
    def git_paths(*args):
        result = run('git', 'ls-files', '-z', *args, cwd=root, capture_output=True)
        return set(result.stdout.decode().split('\0')) - {''}

    visible = git_paths('--cached', '--others', '--exclude-standard')
    extra = visible - TEMPLATE_FILES
    if extra:
        raise ValueError('範本含未列入同步清單的檔案：' + '、'.join(sorted(extra)))
    if sync:
        for name in SHARED_FILES:
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_bytes(shared_content(name))
        visible = git_paths('--cached', '--others', '--exclude-standard')
    missing = TEMPLATE_FILES - visible
    if missing:
        raise ValueError('範本缺少預期檔案：' + '、'.join(sorted(missing)))
    if compare:
        changed = [name for name in SHARED_FILES if (root / name).read_bytes() != shared_content(name)]
        if changed:
            raise ValueError('共用檔案尚未同步：' + '、'.join(changed))
    print(f'GitHub 空白範本檔案清單通過，涵蓋 {len(visible)} 個檔案。', flush=True)


def check_local(root):
    if not (root / 'catalog/articles.json').exists() and not any((root / 'discussions').glob('*/article.json')):
        run(sys.executable, 'tools/workspace.py', 'index', cwd=root)
    run(sys.executable, 'tools/workspace.py', 'check', cwd=root)
    run(sys.executable, 'tools/reader.py', 'check', cwd=root)
    check_progress(root)
    run(sys.executable, '-m', 'unittest', 'discover', '-s', 'tools', cwd=root)
    run('node', '--test', 'tools/test_comment_paging.cjs', cwd=root)


def check_progress(root):
    active = defaultdict(list)
    completed = {}
    issues = []
    for path in (root / 'discussions').glob('*/raw/*/progress.json'):
        data = json.loads(path.read_text(encoding='utf-8'))
        registered = {(root / batch['path']).resolve() for batch in data['batches']}
        missing = [str(batch) for batch in registered if not batch.is_file()]
        unregistered = {batch.resolve() for batch in path.parent.glob('batches/*.json')} - registered
        if missing or unregistered:
            issues.append(f'{path.relative_to(root)} 有缺失或尚未登記的批次')
        link = data.get('snapshot_path') if data['finished'] else data.get('superseded_by')
        if data['finished'] or link:
            if not link or not (root / link).is_file():
                issues.append(f'{path.relative_to(root)} 的快照或替代進度路徑無效')
            elif data['finished'] and json.loads((root / link).read_text(encoding='utf-8')).get('complete') is True:
                started = datetime.fromisoformat(data['started_at'])
                post_id = data['post_id']
                completed[post_id] = max(started, completed.get(post_id, started))
        else:
            active[data['post_id']].append(datetime.fromisoformat(data['started_at']))
    for post_id, starts in active.items():
        if len(starts) > 1:
            issues.append(f'{post_id} 有 {len(starts)} 份待接續進度，請核對 STATE')
        if post_id in completed and any(started < completed[post_id] for started in starts):
            issues.append(f'{post_id} 已有較新且完成核對的快照，請核對待接續的舊進度')
    if issues:
        raise ValueError('；'.join(issues))
    print(f'收集進度檢查通過，{len(active)} 篇待接續。', flush=True)


def smoke(root):
    with tempfile.TemporaryDirectory(prefix='liubai-workflow-') as directory:
        scratch = Path(directory)
        for name in ('catalog/topics.json', 'templates/article.md', 'templates/state.md', 'index.html', 'web/app.js', 'web/style.css',
                     'web/assets/crawwl-logo.svg', 'web/assets/crawwl-favicon.svg', 'web/assets/favicon-32.png',
                     'tools/prepare_reader_export.mjs'):
            destination = scratch / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / name, destination)

        def command(tool, *args, **options):
            return run(sys.executable, f'tools/{tool}.py', '--root', str(scratch), *args, cwd=root, **options)

        post_id = '123456789'
        url = f'https://www.dcard.tw/f/example/p/{post_id}'
        title = '驗收用討論'
        command('workspace', 'index')
        command('workspace', 'init', url, '--title', title)
        progress = command('collection', 'start', post_id, capture_output=True).stdout.decode('utf-8').strip()
        batch = json.loads((root / 'templates/collection-batch.json').read_text(encoding='utf-8'))
        batch.update(post_id=post_id, source_url=url, title=title, board_name='驗收看板', post_text='測試原文')
        batch['comments'] = [dict(floor='B1', parent=None, status='readable', text='測試留言')]
        batch['resume']['last_floor'] = 'B1'
        for verified in (False, True):
            batch['completion'].update(verified=verified, displayed_total=1, unexpanded_threads=[], unread_ranges=[], pending_media=[])
            batch['observed_at'] = f'2026-11-03T12:0{int(verified)}:00+08:00'
            path = scratch / 'input.json'
            path.write_text(json.dumps(batch, ensure_ascii=False), encoding='utf-8')
            command('collection', 'add-batch', progress, str(path))
            if not verified:
                try:
                    command('collection', 'finish', progress, capture_output=True)
                except subprocess.CalledProcessError as exc:
                    if '尚未完成核對' not in exc.stderr.decode('utf-8'):
                        raise
                else:
                    raise ValueError('未完成的文章不應自動上架')
        command('collection', 'finish', progress)
        command('collection', 'finish', progress)
        report_path = f'discussions/{post_id}/analysis/test.html'
        (scratch / report_path).write_text(f'<p><a href="../../../index.html#post={post_id}&amp;floor=B1">測試樓層</a></p>', encoding='utf-8')
        manifest_path = scratch / f'discussions/{post_id}/article.json'
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        manifest['artifacts'].append({'role': 'report', 'path': report_path})
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
        topic_dir = scratch / 'topics/notes/essence'
        topic_dir.mkdir(parents=True)
        topic = {'id': 'test', 'title': '驗收精華', 'intro': '測試資料', 'updated': '2026-11-03',
                 'sections': [{'title': '測試段落', 'items': [{'text': '摘要', 'sources': [
                     {'article_id': post_id, 'floor': 'B1', 'label': '測試樓層'}]}]}]}
        (topic_dir / 'test.json').write_text(json.dumps(topic, ensure_ascii=False), encoding='utf-8')
        command('workspace', 'index')
        command('workspace', 'check')
        command('reader', 'check')
        check_progress(scratch)
        result = command('workspace', 'search', title, capture_output=True).stdout.decode('utf-8')
        catalog = (scratch / 'web/data/catalog.js').read_text(encoding='utf-8')
        article_data = (scratch / f'web/data/{post_id}.js').read_text(encoding='utf-8')
        if post_id not in result or '"floor":"B1"' not in catalog or report_path not in article_data:
            raise ValueError('驗收文章搜尋、分析或精華樓層連結失敗')
        # Exercise the portable export on a published synthetic post, not real records.
        exported = json.loads(run('node', 'tools/prepare_reader_export.mjs', cwd=scratch, capture_output=True).stdout)
        dist = scratch / 'public-reader-export/dist'
        if exported['articles'] != 1 or exported['essence'] != 1 or exported['reports'] != 1:
            raise ValueError('隔離輸出缺少已上架文章、分析或精華')
        required = ('index.html', f'p/{post_id}/index.html', 'e/test/index.html', report_path,
                    'web/assets/crawwl-logo.svg', f'web/data/{post_id}.js')
        if not all((dist / name).is_file() for name in required):
            raise ValueError('隔離輸出缺少入口或必要資產')
        leaked = [p for p in dist.rglob('*') if p.is_file() and
                  ('raw' in p.relative_to(dist).parts or p.name in ('STATE.md', 'article.json', 'input.json', 'hosting.json'))]
        if leaked:
            raise ValueError('隔離輸出含私人工作紀錄或主機識別')
    print('完整流程通過，涵蓋新建、分批、未完成不上架、續跑、分析、搜尋、精華回查與隔離輸出。', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--template', type=Path, help='核對指定的 GitHub 範本副本及共用檔案')
    parser.add_argument('--sync-template', action='store_true', help='從此工作區更新範本的共用檔案')
    parser.add_argument('--template-only', action='store_true', help='驗證目前工作區即為空白 GitHub 範本')
    args = parser.parse_args()
    if args.sync_template and not args.template:
        parser.error('--sync-template 需要 --template')
    try:
        if args.template_only:
            check_template(ROOT, compare=False)
        if args.template:
            template = args.template.resolve()
            check_template(template, compare=True, sync=args.sync_template)
        check_local(ROOT)
        smoke(ROOT)
        if args.template:
            check_local(template)
            smoke(template)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f'檢視失敗：{exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
