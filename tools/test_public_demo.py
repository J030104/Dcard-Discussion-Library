"""Guard the public demo boundary, separate from local collection data."""
import json
from pathlib import Path
import re
import unittest
ROOT=Path(__file__).resolve().parents[1]

@unittest.skipUnless((ROOT/'demo/data.js').is_file(),'No public demo in this workspace')
class PublicDemo(unittest.TestCase):
    def test_source_scope_and_paraphrases(self):
        data=json.loads((ROOT/'demo/data.js').read_text().removeprefix('window.CRAWWL_DEMO=').strip().removesuffix(';'))
        self.assertRegex(data['source_url'],r'^https://www\.dcard\.tw/f/[a-z_]+/p/\d+$')
        self.assertLessEqual(len(data['excerpt']),18)
        self.assertEqual(data['observed_comments'],len(data['positions']))
        self.assertLessEqual(data['observed_comments'],300)
        self.assertTrue(all(p['paraphrase'] is True for p in data['positions']))
        self.assertTrue(all(x['fictional'] is True for x in data['sidebar_examples']))
        forbidden={'author','handle','profile_url','avatar','raw_html','raw_visible_text','post_text','comments'}
        def walk(value):
            if isinstance(value,dict):
                self.assertFalse(forbidden.intersection(value))
                for item in value.values():walk(item)
            elif isinstance(value,list):
                for item in value:walk(item)
        walk(data)
    def test_no_production_configuration(self):
        paths=[p for folder in ('demo','web/assets') for p in (ROOT/folder).rglob('*') if p.is_file()]
        for path in paths:
            if path.suffix not in ('.html','.js','.css','.svg','.md'):continue
            text=path.read_text()
            for token in ('appgprj_','appgdep_','.chatgpt.site','/Users/','dcard.tw/@'):
                self.assertNotIn(token,text,str(path))
if __name__=='__main__':unittest.main()
