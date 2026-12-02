"""Guard the public demo boundary, separate from local collection data."""
import json
from pathlib import Path
import re
import unittest
from functools import partial
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import threading
import serve_reader
ROOT=Path(__file__).resolve().parents[1]

@unittest.skipUnless((ROOT/'demo/data.js').is_file(),'No public demo in this workspace')
class PublicDemo(unittest.TestCase):
    def test_source_scope_and_paraphrases(self):
        data=json.loads((ROOT/'demo/data.js').read_text().removeprefix('window.CRAWWL_DEMO=').strip().removesuffix(';'))
        self.assertRegex(data['source_url'],r'^https://www\.dcard\.tw/f/[a-z_]+/p/\d+$')
        self.assertLessEqual(len(data['excerpt']),18)
        self.assertEqual(data['showcased_comments'],len(data['positions']))
        self.assertGreaterEqual(data['observed_comments'],data['showcased_comments'])
        self.assertGreaterEqual(data['page_displayed_comments'],data['observed_comments'])
        self.assertEqual(len({p['floor'] for p in data['positions']}),data['showcased_comments'])
        floors={p['floor'] for p in data['positions']}
        for section in data['analysis_sections']:
            self.assertTrue(section['floors'])
            self.assertTrue(set(section['floors']).issubset(floors))
        self.assertTrue(set(data['conclusion_floors']).issubset(floors))
        self.assertTrue(all(p['url']==data['source_url']+'/b/'+p['floor'][1:] for p in data['positions']))
        self.assertLessEqual(data['observed_comments'],300)
        self.assertTrue(all(p['paraphrase'] is True for p in data['positions']))
        self.assertTrue(all(x['title_only'] is True and x.get('count') is None for x in data['sidebar_examples']))
        self.assertTrue(all(re.fullmatch(r'https://www\.dcard\.tw/f/[a-z_]+/p/\d+',x['source_url']) for x in data['sidebar_examples']))
        forbidden={'author','handle','profile_url','avatar','raw_html','raw_visible_text','post_text','comments'}
        def walk(value):
            if isinstance(value,dict):
                self.assertFalse(forbidden.intersection(value))
                for item in value.values():walk(item)
            elif isinstance(value,list):
                for item in value:walk(item)
        walk(data)
    def test_documented_local_demo_routes(self):
        class QuietHandler(serve_reader.ReaderHandler):
            def log_message(self, *args):
                pass
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(ROOT)))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            connection = HTTPConnection('127.0.0.1', server.server_port)
            for path, expected in (
                ('/demo/', 200), ('/demo/app.js', 200), ('/demo/data.js', 200),
                ('/demo/style.css', 200), ('/demo/report.html', 200),
                ('/web/assets/crawwl-logo.svg', 200), ('/docs/DEMO_SOURCE.md', 200),
                ('/templates/essence.json', 200),
                ('/demo/../tools/workspace.py', 404),
                ('/demo/%2e%2e/tools/workspace.py', 404),
                ('/.git/config', 404), ('/tools/serve_reader.py', 404),
                ('/templates/', 404),
            ):
                with self.subTest(path=path):
                    connection.request('GET', path)
                    response = connection.getresponse()
                    response.read()
                    self.assertEqual(response.status, expected)
            connection.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_no_production_configuration(self):
        paths=[p for folder in ('demo','web/assets') for p in (ROOT/folder).rglob('*') if p.is_file()]
        for path in paths:
            if path.suffix not in ('.html','.js','.css','.svg','.md'):continue
            text=path.read_text()
            for token in ('appgprj_','appgdep_','.chatgpt.site','/Users/','dcard.tw/@'):
                self.assertNotIn(token,text,str(path))
if __name__=='__main__':unittest.main()
