#!/usr/bin/env python3
"""Check that a successful publication receipt belongs to this exact bundle.

This is a local consistency gate, not a substitute for a hosting provider's
successful deployment response or any separately required visitor check.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit


def bundle_fingerprint(directory):
    directory = Path(directory).resolve(strict=True)
    if not directory.is_dir() or not (directory / 'index.html').is_file():
        raise ValueError('部署封裝缺少 index.html')
    records = []
    for path in sorted(directory.rglob('*')):
        if path.is_symlink():
            raise ValueError('部署封裝不得含符號連結')
        if path.is_file():
            content = path.read_bytes()
            records.append({'path': path.relative_to(directory).as_posix(),
                            'size': len(content),
                            'sha256': hashlib.sha256(content).hexdigest()})
    canonical = json.dumps(records, ensure_ascii=False, sort_keys=True,
                           separators=(',', ':')).encode('utf-8')
    return hashlib.sha256(canonical).hexdigest()


def verify_publication(directory, receipt, project_id=None):
    expected = bundle_fingerprint(directory)
    if not isinstance(receipt, dict) or receipt.get('status') != 'succeeded':
        raise ValueError('尚無部署成功終態；本機完成、來源推送或 pending 都不等於已發布')
    if receipt.get('type') != 'publish':
        raise ValueError('回執不是 publish；saved version 或本機標記不能代替部署')
    for key in ('project_id', 'version_id'):
        if not isinstance(receipt.get(key), str) or not receipt[key].strip():
            raise ValueError(f'部署回執缺少 {key}')
    if not (receipt.get('deployment_id') or receipt.get('id')):
        raise ValueError('部署回執缺少 deployment_id／id')
    if project_id and receipt['project_id'] != project_id:
        raise ValueError('部署回執屬於不同 project_id')
    url = urlsplit(receipt.get('url', ''))
    if url.scheme not in ('https', 'http') or not url.hostname or url.username or url.password:
        raise ValueError('部署回執缺少有效網站網址')
    if not re.fullmatch(r'[0-9a-fA-F]{40}', receipt.get('source_commit_sha', '')):
        raise ValueError('部署回執缺少完整 source_commit_sha')
    actual = receipt.get('bundle_sha256')
    if not isinstance(actual, str) or not re.fullmatch(r'[0-9a-f]{64}', actual):
        raise ValueError('舊部署回執未記錄本輪 bundle_sha256，不能證明本次內容已上線')
    if actual != expected:
        raise ValueError('本輪封裝與成功部署回執不同；不得以舊成功版本結案')
    return {'status': 'publication_receipt_matches_bundle',
            'project_id': receipt['project_id'], 'version_id': receipt['version_id'],
            'deployment_id': receipt.get('deployment_id') or receipt['id'],
            'url': receipt['url'], 'bundle_sha256': expected}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', required=True, type=Path)
    parser.add_argument('--receipt', type=Path)
    parser.add_argument('--project-id')
    parser.add_argument('--fingerprint-only', action='store_true',
                        help='只計算封裝雜湊，不檢查或宣稱部署成功')
    args = parser.parse_args()
    if args.fingerprint_only and args.receipt:
        parser.error('--fingerprint-only 不接受 --receipt')
    if not args.fingerprint_only and not args.receipt:
        parser.error('發布驗收需要 --receipt；只做本機雜湊請用 --fingerprint-only')
    try:
        result = ({'status': 'fingerprint_only_not_published',
                   'bundle_sha256': bundle_fingerprint(args.bundle)}
                  if args.fingerprint_only else verify_publication(
                      args.bundle, json.loads(args.receipt.read_text(encoding='utf-8')),
                      args.project_id))
    except (OSError, ValueError, TypeError) as error:
        print(f'發布驗收未通過：{error}', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
