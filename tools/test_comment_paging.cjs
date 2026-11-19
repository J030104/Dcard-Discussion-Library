// Exercise the reader's actual paging functions without network or a browser.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function reader(comments,view='thread') {
  const node={setAttribute(){},addEventListener(){}};
  const sandbox={window:{addEventListener(){}},location:{protocol:'file:',hostname:''},document:{addEventListener(){},querySelector:()=>node,createElement:()=>({...node}),body:{append(){}}}};
  const source=readFileSync(path.join(__dirname,'../web/app.js'),'utf8')
    .replace("window.addEventListener('hashchange',route);route();","window.addEventListener('hashchange',route);")
    .replace(/\}\)\(\);\s*$/, 'window.testReader={state,commentPages,commentHTML};})();');
  vm.runInNewContext(source,sandbox);
  const api=sandbox.window.testReader;
  sandbox.location.href='file:///reader/index.html';
  sandbox.URL=URL;
  api.state.article={post_id:'123456789',source_url:'https://www.dcard.tw/f/example/p/123456789'};
  api.state.data={comments};api.state.view=view;
  return api;
}
const comment=(floor,parent=null,likes=0)=>({floor,parent,likes,text:'留言',status:'readable'});
const floors=pages=>JSON.parse(JSON.stringify(pages.map(p=>p.map(c=>c.floor))));
test('a root with over 99 replies stays on one page',()=>{
  const comments=[comment('B1'),...Array.from({length:105},(_,i)=>comment(`B1-${i+1}`,'B1')),comment('B2')];
  const {commentPages}=reader(comments);const pages=floors(commentPages());
  assert.equal(pages[0].length,106);assert.deepEqual(pages[1],['B2']);
  assert.equal(new Set(pages.flat()).size,comments.length);
});
test('a page crosses its target only at a complete thread boundary',()=>{
  const comments=[comment('B1'),...Array.from({length:59},(_,i)=>comment(`B1-${i+1}`,'B1')),comment('B2'),...Array.from({length:49},(_,i)=>comment(`B2-${i+1}`,'B2')),comment('B3')];
  const {commentPages}=reader(comments);const pages=floors(commentPages());
  assert.equal(pages[0].length,110);assert.equal(pages[0].at(-1),'B2-49');assert.deepEqual(pages[1],['B3']);
});
test('custom minimum and nested replies stay together',()=>{
  const {state,commentPages}=reader([comment('B1'),comment('B1-1','B1'),comment('B1-2','B1-1'),comment('B2')]);
  state.pageSize=2;assert.deepEqual(floors(commentPages()),[['B1','B1-1','B1-2'],['B2']]);
});
test('flat likes ordering keeps complete thread membership per page',()=>{
  const {state,commentPages}=reader([comment('B1',null,1),comment('B1-1','B1',20),comment('B1-2','B1',5),comment('B2',null,10)],'flat');
  state.pageSize=2;state.sort='likes';assert.deepEqual(floors(commentPages()),[['B1-1','B1-2','B1'],['B2']]);
});
test('filtered results and empty results remain valid pages',()=>{
  const comments=[comment('B1'),comment('B1-1','B1'),comment('B1-2','B1'),comment('B2')];comments[1].text='命中';comments[2].text='命中';
  const {state,commentPages}=reader(comments);state.query='命中';state.pageSize=1;
  assert.deepEqual(floors(commentPages()),[['B1-1','B1-2']]);state.query='沒有';assert.deepEqual(floors(commentPages()),[[]]);
});

const pollURL = 'https://www.dcard.tw/f/example/p/123456780';
const pollComment = {
  ...comment('B2'),
  text: 'Example Forum\n範例作者\n1/1/2000\n你想先看哪一篇？\n第一篇\n60%\n第二篇\n40%\n10 votes ・ Poll is closed',
  links: [
    {url: 'https://www.dcard.tw/f/example', text: 'Example Forum'},
    {url: pollURL, text: '1/1/2000'},
  ],
  media: [
    {kind: 'image', status: 'downloaded', local_path: 'board.webp', description: 'Example'},
    {kind: 'image', status: 'downloaded', local_path: 'author.webp', description: '範例作者'},
  ],
};

test('a saved poll renders as one linked quote with its results',()=>{
  const {commentHTML}=reader([pollComment]);
  const html=commentHTML(pollComment);
  assert.equal((html.match(/class="poll-quote"/g)||[]).length,1);
  assert.match(html,/class="poll-quote" href="https:\/\/www\.dcard\.tw\/f\/example\/p\/123456780"/);
  assert.match(html,/你想先看哪一篇？/);
  assert.match(html,/第一篇<\/span><strong>60%/);
  assert.match(html,/第二篇<\/span><strong>40%/);
  assert.match(html,/10 票 · 投票已截止/);
  assert.doesNotMatch(html,/class="(?:media-note|link-card|comment-text)|Poll is closed/);
});

test('a poll quote preserves surrounding commentary and unrelated attachments',()=>{
  const c={...pollComment,
    text:'我的看法\n'+pollComment.text+'\n補充說明',
    links:[...pollComment.links,{url:'https://example.com/',text:'補充來源'}],
    media:[...pollComment.media,{kind:'image',status:'downloaded',local_path:'extra.webp',description:'補充圖片'}]};
  const {commentHTML}=reader([c]);
  const html=commentHTML(c);
  assert.match(html,/我的看法[\s\S]*class="poll-quote"[\s\S]*補充說明/);
  assert.match(html,/class="media-note"[\s\S]*extra\.webp/);
  assert.match(html,/class="link-card" href="https:\/\/example\.com\//);
});

test('an ordinary Dcard link or an unrecognised poll retains its existing content',()=>{
  const c={...pollComment,text:pollComment.text.replace('60%','109%')};
  const {commentHTML}=reader([c]);
  assert.match(commentHTML(c),/class="comment-text[\s\S]*109%[\s\S]*class="media-note"/);
  assert.match(commentHTML(c),/class="link-card"[\s\S]*123456780/);
  const ordinary={...comment('B1'),text:'相關文章',links:[pollComment.links.at(-1)]};
  assert.match(commentHTML(ordinary),/class="link-card" href="https:\/\/www\.dcard\.tw\/f\/example\/p\/123456780"/);
  assert.doesNotMatch(commentHTML(ordinary),/class="poll-quote"/);
});
