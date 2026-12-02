"""Regression checks for snapshot integrity and resumable local publication."""
import contextlib
import copy
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import collection
import reader
import serve_reader
import workspace as ws


class ReaderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for path in ['catalog', 'discussions/123456789/raw', 'web/data']:
            (self.root / path).mkdir(parents=True)
        (self.root/'catalog/topics.json').write_text(ws.dump({'schema_version':1,'topics':[]}))
        for name in ['README.md','STATE.md']:
            (self.root/'discussions/123456789'/name).write_text('測試文章\n')
        for path in ['index.html','web/app.js','web/style.css']:
            (self.root/path).write_text('test')
        self.article = {'schema_version':1,'post_id':'123456789','source_url':'https://www.dcard.tw/f/test/p/123456789','title':'測試','board':'test','status':'整理中','topics':[],'updated_on':'2026-11-03','summary':'','snapshots':[],'artifacts':[]}
        self.manifest = self.root/'discussions/123456789/article.json'
        self.manifest.write_text(ws.dump(self.article))
        self.source = {'source_url':self.article['source_url'],'post_text':'原文\n保留','comments':[self.comment('B1'),self.comment('B1-1','B1')]}

    def comment(self,floor,parent=None):
        return {'floor':floor,'parent':parent,'status':'readable','text':'<script>alert(1)</script> B1','likes':0,'date_display':'5/31 10:17','author_label':'同校不等於同人'}

    def normalize(self,source=None):
        path=self.root/'discussions/123456789/raw/source.json'
        path.write_text(ws.dump(source or self.source))
        return reader.normalize(self.root,self.article|{'reader':{'published':True,'source_path':str(path.relative_to(self.root))}})

    def test_preserves_unknown_year_and_zero_likes(self):
        c=self.normalize()['comments'][0]
        self.assertIsNone(c['date_iso']);self.assertEqual(c['likes'],0)
        self.assertEqual(c['author']['kind'],'unknown')

    def test_duplicate_floor_rejected(self):
        source=copy.deepcopy(self.source);source['comments'].append(source['comments'][0])
        with self.assertRaisesRegex(ValueError,'重複'):self.normalize(source)

    def test_missing_parent_rejected(self):
        source=copy.deepcopy(self.source);source['comments'][1]['parent']='B9'
        with self.assertRaisesRegex(ValueError,'父層'):self.normalize(source)

    def test_reply_cycle_rejected(self):
        source=copy.deepcopy(self.source);source['comments'][0]['parent']='B1-1'
        with self.assertRaisesRegex(ValueError,'循環'):self.normalize(source)

    def test_json_literal_cannot_close_script(self):
        data={'text':'</script><script>evil()</script>\u2028'}
        encoded=reader.js(data)
        self.assertNotIn('<',encoded);self.assertEqual(json.loads(encoded),data)

    def test_local_media_cannot_escape_workspace(self):
        source=copy.deepcopy(self.source);source['comments'][0]['media']=[{'kind':'image','local_path':'../../outside.png'}]
        with self.assertRaises(ValueError):self.normalize(source)

    def test_essence_sources_must_resolve_without_exporting_private_fields(self):
        progress = self.begin()
        self.add(progress, self.source['comments'], complete=True)
        with contextlib.redirect_stdout(io.StringIO()):
            collection.finish(self.root, progress)
        path = self.root / 'topics/notes/essence/qualcomm.json'
        path.parent.mkdir(parents=True)
        internal = {'label': '樓層', 'article_id': '123456789', 'floor': 'B1-1'}
        external = {'label': '外部', 'url': 'https://example.org/company'}
        item = {'text': '內文', 'sources': [internal, external], 'confidence': '中', 'internal_notes': '不應匯出'}
        topic = {'id': 'qualcomm', 'title': '高通', 'intro': '摘要', 'updated': '2026-11-15',
                 'sections': [{'title': '面試', 'items': [item]}]}
        path.write_text(ws.dump(topic))
        catalog = reader.generate(self.root)['web/data/catalog.js']
        self.assertIn('"floor":"B1-1"', catalog)
        self.assertIn('"confidence":"中"', catalog)
        self.assertNotIn('不應匯出', catalog)
        for ref, error in [(internal | {'floor': 'B999'}, '不存在的樓層'),
                           (internal | {'article_id': '999'}, '已上架'),
                           (external | {'url': 'file:///tmp/private'}, 'HTTPS')]:
            with self.subTest(ref=ref):
                item['sources'] = [ref]
                path.write_text(ws.dump(topic))
                with self.assertRaisesRegex(ValueError, error):
                    reader.generate(self.root)

    def begin(self):
        with contextlib.redirect_stdout(io.StringIO()):collection.start(self.root,'123456789')
        return str(next(self.root.glob('discussions/*/raw/*/progress.json')).relative_to(self.root))

    def add(self,progress,comments,complete=False,total=2,method="測試"):
        batch={'post_id':'123456789','source_url':self.article['source_url'],'post_text':'原文','observed_at':'2026-11-03T12:00:00+08:00','method':method,'sort':'Oldest','comments':comments,'resume':{'last_floor':comments[-1]['floor']},'completion':{'verified':complete,'displayed_total':total,'unexpanded_threads':[],'unread_ranges':[],'pending_profiles':[],'pending_media':[]}}
        path=self.root/'input.json';path.write_text(ws.dump(batch))
        with contextlib.redirect_stdout(io.StringIO()):collection.add(self.root,progress,path)

    def test_batches_resume_deduplicate_and_publish(self):
        progress=self.begin();self.add(progress,[self.comment('B1')]);first=next(self.root.glob('discussions/*/raw/*/batches/0001.json')).read_bytes()
        self.add(progress,[self.comment('B1'),self.comment('B1-1','B1')],True)
        with contextlib.redirect_stdout(io.StringIO()):collection.finish(self.root,progress)
        current=ws.read_json(self.manifest);data=reader.normalize(self.root,current)
        self.assertEqual(len(data['comments']),2);self.assertTrue(data['collection']['complete'])
        self.assertEqual(next(self.root.glob('discussions/*/raw/*/batches/0001.json')).read_bytes(),first)
        self.assertTrue((self.root/'web/data/123456789.js').is_file())
        with self.assertRaisesRegex(ValueError,'已完成'):collection.add(self.root,progress,self.root/'input.json')

    def test_snapshot_preserves_actual_browser_methods(self):
        progress=self.begin()
        self.add(progress,[self.comment('B1')],method='Chrome 可見頁面')
        self.add(progress,[self.comment('B1-1','B1')],complete=True,method='另一瀏覽器可見頁面')
        with contextlib.redirect_stdout(io.StringIO()):collection.finish(self.root,progress)
        snapshot=ws.read_json((self.root/progress).with_name('snapshot.json'))
        self.assertEqual(snapshot['method'],'Chrome 可見頁面；另一瀏覽器可見頁面')
        self.assertNotIn('Microsoft Edge',snapshot['method'])

    def test_saved_batch_is_recovered_when_progress_write_fails(self):
        progress = self.begin()
        input_path = self.root / 'input.json'
        write = ws.atomic_write

        def interrupt_after_batch(path, content):
            if path.name == 'progress.json':
                raise OSError('模擬中斷')
            write(path, content)

        with patch.object(ws, 'atomic_write', side_effect=interrupt_after_batch):
            with self.assertRaisesRegex(OSError, '模擬中斷'):
                self.add(progress, [self.comment('B1')])
        batch = next(self.root.glob('discussions/*/raw/*/batches/0001.json'))
        original = batch.read_bytes()
        with contextlib.redirect_stdout(io.StringIO()):
            collection.add(self.root, progress, input_path)
            collection.add(self.root, progress, input_path)
        self.assertEqual(batch.read_bytes(), original)
        self.assertEqual(len(ws.read_json(self.root / progress)['batches']), 1)

    def test_finish_recovers_after_snapshot_and_after_manifest_updates(self):
        progress = self.begin()
        self.add(progress, self.source['comments'], complete=True)
        write = ws.atomic_write

        def interrupt_before_manifest(path, content):
            if path == self.manifest.resolve():
                raise OSError('模擬清單中斷')
            write(path, content)

        with patch.object(ws, 'atomic_write', side_effect=interrupt_before_manifest):
            with self.assertRaisesRegex(OSError, '模擬清單中斷'):
                collection.finish(self.root, progress)
        snapshot = (self.root / progress).with_name('snapshot.json')
        original = snapshot.read_bytes()
        with patch.object(ws, 'rebuild', side_effect=OSError('模擬重建中斷')):
            with self.assertRaisesRegex(OSError, '模擬重建中斷'):
                collection.finish(self.root, progress)
        state = self.manifest.with_name('STATE.md')
        with contextlib.redirect_stdout(io.StringIO()):
            collection.finish(self.root, progress)
            collection.finish(self.root, progress)
        self.assertTrue(ws.read_json(self.root / progress)['finished'])
        self.assertEqual(snapshot.read_bytes(), original)
        self.assertEqual(len(ws.read_json(self.manifest)['snapshots']), 1)
        self.assertEqual(state.read_text(encoding='utf-8').count('分批上架紀錄'), 1)
        self.assertTrue((self.root / 'web/data/123456789.js').is_file())

    def test_incomplete_requires_explicit_partial_and_marks_status(self):
        progress=self.begin();self.add(progress,[self.comment('B1')],total=10)
        with self.assertRaisesRegex(ValueError,'尚未完成'):collection.finish(self.root,progress)
        self.assertFalse(list(self.root.glob('discussions/*/raw/*/snapshot.json')))
        with contextlib.redirect_stdout(io.StringIO()):collection.finish(self.root,progress,True)
        self.assertEqual(ws.read_json(self.manifest)['status'],'整理中')

    def test_resolved_limitation_keeps_original_batch(self):
        progress=self.begin();self.add(progress,[self.comment('B1')],True,total=1)
        path=self.root/'input.json';batch=ws.read_json(path)
        batch['limitations']=['版本尚未取得','刪文不恢復']
        path.write_text(ws.dump(batch))
        with contextlib.redirect_stdout(io.StringIO()):collection.add(self.root,progress,path)
        original=next(self.root.glob('discussions/*/raw/*/batches/0002.json')).read_bytes()
        batch['limitations']=['歷史版本已補齊'];batch['resolved_limitations']=['版本尚未取得']
        path.write_text(ws.dump(batch))
        with contextlib.redirect_stdout(io.StringIO()):
            collection.add(self.root,progress,path);collection.finish(self.root,progress)
        data=ws.read_json(next(self.root.glob('discussions/*/raw/*/snapshot.json')))
        self.assertEqual(data['limitations'],['刪文不恢復','歷史版本已補齊'])
        self.assertEqual(next(self.root.glob('discussions/*/raw/*/batches/0002.json')).read_bytes(),original)

    def test_invalid_final_snapshot_does_not_poison_retry(self):
        progress=self.begin();self.add(progress,[self.comment('B1-1','B1')],True,total=1)
        with self.assertRaisesRegex(ValueError,'父層'):collection.finish(self.root,progress)
        self.assertFalse(list(self.root.glob('discussions/*/raw/*/snapshot.json')))
        self.add(progress,[self.comment('B1')],True,total=2)
        with contextlib.redirect_stdout(io.StringIO()):collection.finish(self.root,progress)
        self.assertTrue(ws.read_json(self.manifest)['reader']['published'])

    def test_missing_about_blocks_full_completion(self):
        c=self.comment('B1');c['author']={'label':'卡稱','kind':'pseudonym','handle':'example'}
        progress=self.begin();self.add(progress,[c],True,total=1)
        path=self.root/progress;data=ws.read_json(path);data['collect_about']=True;path.write_text(ws.dump(data))
        with self.assertRaisesRegex(ValueError,'About'):collection.finish(self.root,progress)

    def test_about_is_optional_by_default(self):
        c=self.comment('B1');c['author']={'label':'卡稱','kind':'pseudonym','handle':'example'}
        progress=self.begin();self.add(progress,[c],True,total=1)
        path=self.root/'input.json';batch=ws.read_json(path)
        batch['completion']['pending_profiles']=['example']
        path.write_text(ws.dump(batch))
        with contextlib.redirect_stdout(io.StringIO()):
            collection.add(self.root,progress,path)
            collection.finish(self.root,progress)
        self.assertTrue(ws.read_json(self.manifest)['reader']['published'])

    def test_board_categories_persist_and_leave_topic_tags_separate(self):
        result=serve_reader.classify(self.root,{'action':'create_category','board':'test','name':'自訂分類'})
        cid=result['boards'][0]['categories'][0]['id']
        serve_reader.classify(self.root,{'action':'assign_article','board':'test','post_id':'123456789','categories':[cid]})
        self.assertEqual(ws.read_json(self.manifest)['board_categories'],[cid])
        self.assertEqual(ws.read_json(self.manifest)['topics'],[])
        serve_reader.classify(self.root,{'action':'rename_category','board':'test','id':cid,'name':'新名稱'})
        self.assertEqual(ws.read_json(self.root/'catalog/boards.json')['boards'][0]['categories'][0]['name'],'新名稱')
        serve_reader.classify(self.root,{'action':'delete_category','board':'test','id':cid})
        self.assertEqual(ws.read_json(self.manifest)['board_categories'],[])
        self.assertTrue(list(self.root.glob('catalog/history/*/123456789.json')))

    def test_board_category_cannot_be_assigned_to_another_board(self):
        (self.root/'catalog/boards.json').write_text(ws.dump({'schema_version':1,'boards':[{'id':'test','name':'測試板','categories':[]},{'id':'other','name':'另一板','categories':[{'id':'custom-only','name':'別板分類'}]}]}))
        original=self.manifest.read_bytes()
        with self.assertRaisesRegex(ValueError,'這個看板'):
            serve_reader.classify(self.root,{'action':'assign_article','board':'test','post_id':'123456789','categories':['custom-only']})
        self.assertEqual(original,self.manifest.read_bytes())


if __name__=='__main__':
    unittest.main()
