/* Private local reader. Source text is escaped; no remote libraries or requests. */
(() => {
  'use strict';
  const catalog = window.READER_CATALOG || {articles: [], topics: []};
  const essence = catalog.essence || [];
  const cache = new Map(), pending = new Map();
  window.DiscussionData = {register(data) { cache.set(data.post_id, data); pending.get(data.post_id)?.resolve(data); pending.delete(data.post_id); }};
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const unknown = v => v === null || v === undefined || v === '' ? '未收集' : esc(v);
  const safeURL = value => { try { const u = new URL(value, document.baseURI || location.href); return ['http:', 'https:', 'file:'].includes(u.protocol) ? u.href : '#'; } catch { return '#'; } };
  const link = (url, text, cls='') => `<a class="${cls}" href="${esc(safeURL(url))}" target="_blank" rel="noreferrer noopener">${esc(text)}</a>`;
  document.addEventListener('keydown',e=>{if(e.key==='Tab')document.body.classList.add('keyboard-navigation');},true);
  document.addEventListener('pointerdown',()=>document.body.classList.remove('keyboard-navigation'),true);
  const natural = (a,b) => a.localeCompare(b,'zh-Hant',{numeric:true});
  let savedPageSize=100;
  try { const n=Number(localStorage.getItem('liubai-comments-per-page')); if(Number.isInteger(n)&&n>=1&&n<=1000)savedPageSize=n; } catch {}
  const state = {page:1, pageSize:savedPageSize, board:'all', category:'all', article:null, data:null, tab:'read', query:'', sort:'floor', view:'thread', categoryFilter:'', op:false, substantive:false, expanded:new Set(), textExpanded:new Set(), globalQuery:'', articleSort:'updated'};
  const canEditCategories = ['http:', 'https:'].includes(location.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  let analysisObserver;
  let routeToken = 0, toastTimer, navigationComments=[], navigationPages=new Map(), previewIndex=0, scrollFrame;
  const floorNavigator=$('#floor-navigator');
  const essenceLink=$('#essence-link');
  const essenceAccordion=$('#essence-accordion');
  let essencePointerInside=false;
  essenceAccordion.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){essencePointerInside=true;essenceAccordion.open=true;}});
  essenceAccordion.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){essencePointerInside=false;essenceAccordion.open=false;}});
  essenceAccordion.addEventListener('focusin',()=>{if(document.body.classList.contains('keyboard-navigation'))essenceAccordion.open=true;});
  essenceAccordion.addEventListener('focusout',e=>{if(!essenceAccordion.contains(e.relatedTarget)&&!essencePointerInside)essenceAccordion.open=false;});
  const SIDEBAR_ARTICLE_LIMIT = 5;
  const publicReader = Boolean($('meta[name="reader-public"]')?.content);
  $('.brand').href = publicReader ? '/' : 'index.html';
  const directRoute = $('meta[name="reader-route"]')?.content;
  if(directRoute) $('.skip').href = new URL('#main', location.href).href;
  function shareButton(path) {
    return publicReader ? `<button type="button" class="share-button" data-share-path="${esc(path)}" aria-label="分享這一頁" title="分享這一頁"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7.7 10.8 8.1-4.6m-8.1 7 8.1 4.6"/><circle cx="5.3" cy="12" r="2.7"/><circle cx="18.2" cy="5" r="2.7"/><circle cx="18.2" cy="19" r="2.7"/></svg></button>` : '';
  }
  function showShare(path) {
    const input = $('#share-url');
    input.value = new URL(path, location.origin).href;
    $('#share-status').textContent = '';
    $('#share-dialog').showModal();
    input.select();
  }
  async function copyShareURL() {
    const input = $('#share-url');
    try {
      await navigator.clipboard.writeText(input.value);
      $('#share-status').textContent = '已複製短網址。';
    } catch {
      input.focus();
      input.select();
      $('#share-status').textContent = '網址已選取，可手動複製。';
    }
  }
  function toast(message) { $('#toast').textContent=message; $('#toast').classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3600); }
  function load(entry) {
    if (cache.has(entry.post_id)) return Promise.resolve(cache.get(entry.post_id));
    if (pending.has(entry.post_id)) return pending.get(entry.post_id).promise;
    let resolve, reject;
    const promise=new Promise((a,b)=>{resolve=a;reject=b;});
    pending.set(entry.post_id,{promise,resolve,reject});
    const script=document.createElement('script'); script.src=entry.data_path;
    script.onerror=()=>{pending.delete(entry.post_id);script.remove();reject(new Error('文章資料無法載入，請重新建立網站資料。'));};
    document.head.append(script);return promise;
  }
  function filteredArticles() {
    const q=state.globalQuery.trim().toLocaleLowerCase();
    return catalog.articles.filter(a=>(state.board==='all'||a.board===state.board) && (state.category==='all'||(state.category==='uncategorized'? !a.board_categories?.length:a.board_categories?.includes(state.category))) && (!q||[a.title,a.post_id,a.summary,a.board,a.board_name,...a.topics.map(t=>catalog.topics.find(x=>x.id===t)?.name),...(catalog.boards?.find(b=>b.id===a.board)?.categories||[]).filter(c=>a.board_categories?.includes(c.id)).map(c=>c.name)].join(' ').toLocaleLowerCase().includes(q)))
      .sort((a,b)=> { if(state.articleSort==='title')return natural(a.title,b.title); if(state.articleSort==='comments')return b.slots-a.slots; if(state.articleSort==='likes')return (b.likes??-1)-(a.likes??-1); if(state.articleSort==='published')return String(b.post_date_iso||'').localeCompare(a.post_date_iso||'');return b.updated_on.localeCompare(a.updated_on)||natural(b.post_id,a.post_id); });
  }
  const boardFlyout=$('#board-flyout');
  let boardTrigger=null, boardCloseTimer;
  function closeBoardMenu(restoreFocus=false) {
    clearTimeout(boardCloseTimer);
    if(!boardTrigger)return;
    const trigger=boardTrigger;boardTrigger=null;
    boardFlyout.hidePopover();trigger.setAttribute('aria-expanded','false');
    if(restoreFocus)trigger.focus({preventScroll:true});
  }
  function positionBoardMenu() {
    if(!boardTrigger)return;
    const r=boardTrigger.getBoundingClientRect(), box=boardFlyout.getBoundingClientRect();
    const toRight=r.right+6+box.width<=innerWidth-8;
    const x=toRight?r.right+6:Math.min(r.left,innerWidth-box.width-8);
    const y=toRight?r.top:r.bottom+6;
    boardFlyout.style.left=Math.max(8,x)+'px';
    boardFlyout.style.top=Math.max(8,Math.min(y,innerHeight-box.height-8))+'px';
  }
  function openBoardMenu(trigger, focus=false) {
    clearTimeout(boardCloseTimer);
    if(boardTrigger!==trigger){
      closeBoardMenu();boardTrigger=trigger;
      boardFlyout.replaceChildren(trigger.nextElementSibling.content.cloneNode(true));
      boardFlyout.showPopover();trigger.setAttribute('aria-expanded','true');positionBoardMenu();
    }
    if(focus)boardFlyout.querySelector('button')?.focus({preventScroll:true});
  }
  function scheduleBoardClose() {
    clearTimeout(boardCloseTimer);boardCloseTimer=setTimeout(()=>{if(!boardFlyout.contains(document.activeElement))closeBoardMenu();},180);
  }
  $('#categories').addEventListener('pointerover',e=>{const b=e.target.closest('[data-board-menu]');if(b&&e.pointerType==='mouse')openBoardMenu(b);});
  $('#categories').addEventListener('pointerout',e=>{const b=e.target.closest('[data-board-menu]');if(b===boardTrigger&&b&&!b.contains(e.relatedTarget))scheduleBoardClose();});
  boardFlyout.addEventListener('pointerenter',()=>clearTimeout(boardCloseTimer));
  boardFlyout.addEventListener('pointerleave',scheduleBoardClose);
  boardFlyout.addEventListener('focusout',e=>{if(!boardFlyout.contains(e.relatedTarget))scheduleBoardClose();});
  document.addEventListener('pointerdown',e=>{if(boardTrigger&&!boardFlyout.contains(e.target)&&!boardTrigger.contains(e.target))closeBoardMenu();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&boardTrigger){e.preventDefault();closeBoardMenu(true);}});
  window.addEventListener('resize',positionBoardMenu);
  window.addEventListener('scroll',positionBoardMenu,{capture:true,passive:true});
  function renderLibrary() {
    closeBoardMenu();
    $('#library-count').textContent=catalog.articles.length;
    const category = (board,id,name,count,child=false) => {const active=state.board===board&&state.category===id;return `<button class="category ${child?'board-child':''} ${active?'active':''}" data-board="${esc(board)}" data-category="${esc(id)}" aria-pressed="${active}"><span>${esc(name)}</span><span>${count}</span></button>`;};
    $('#categories').innerHTML=category('all','all','▤　全部文章',catalog.articles.length)+(catalog.boards||[]).filter(b=>catalog.articles.some(a=>a.board===b.id)).sort((a,b)=>(a.kind==='personal')-(b.kind==='personal')).map(b=>{
      const articles=catalog.articles.filter(a=>a.board===b.id);
      return `${b.kind==='personal'?'<div class="source-group-label">其他來源</div>':b.kind==='unknown'?'<div class="source-group-label">看板待確認</div>':''}<div class="board-group"><button class="category board-trigger ${state.board===b.id?'active':''}" data-board-menu aria-expanded="false" aria-controls="board-flyout"><span>${esc(b.name)}</span><span class="board-count">${articles.length}<span aria-hidden="true">›</span></span></button><template><div class="board-flyout-title">${esc(b.name)}</div>${category(b.id,'all',b.kind==='personal'?'個人頁全部文章':'看板全部文章',articles.length,true)}${(b.categories||[]).map(c=>category(b.id,c.id,c.name,articles.filter(a=>a.board_categories?.includes(c.id)).length,true)).join('')}${category(b.id,'uncategorized','未分類',articles.filter(a=>!a.board_categories?.length).length,true)}<button class="add-category" data-manage-board="${esc(b.id)}">＋ 管理板內分類</button></template></div>`;
    }).join('');
    const articles=filteredArticles();$('#list-count').textContent=articles.length>SIDEBAR_ARTICLE_LIMIT?`前 ${SIDEBAR_ARTICLE_LIMIT} / ${articles.length}`:articles.length;
    $('#view-all-articles').href=libraryHash();
    $('#view-all-articles').textContent=`查看全部 ${articles.length} 篇`;
    $('#article-list').innerHTML=articles.slice(0,SIDEBAR_ARTICLE_LIMIT).map(a=>`<button class="article-card ${state.article?.post_id===a.post_id?'active':''}" data-article="${a.post_id}" ${state.article?.post_id===a.post_id?'aria-current="page"':''}><small>${esc(a.board_name||'看板待確認')} · ${a.post_date?esc(a.post_date):'發布時間未收集'}</small><strong>${esc(a.title)}</strong><small>♡ ${unknown(a.likes)}　·　${a.slots} 個留言</small><div class="card-note">${esc(a.status)} <span class="dot">／</span> 整理於 ${esc(a.updated_on)}</div></button>`).join('')||'<div class="empty">這個分類沒有符合的文章。</div>';
  }
  function libraryHash() {
    const params=new URLSearchParams();
    if(state.board!=='all')params.set('board',state.board);
    if(state.category!=='all')params.set('category',state.category);
    return '#library'+(params.size?'?'+params:'');
  }
  function openLibrary() {
    const hash=libraryHash();
    if(location.hash===hash)route();else location.hash=hash;
  }
  function selectCategory(board,id) {
    state.board=board;state.category=id;
    if(board==='all'){state.globalQuery='';$('#article-search').value='';}
    openLibrary();
  }
  function renderCatalogue() {
    state.article=null;state.data=null;
    $('#tabs').hidden=true;floorNavigator.hidden=true;$('#outline').innerHTML='';
    navigationComments=[];navigationPages.clear();
    renderLibrary();
    const articles=filteredArticles(), board=catalog.boards?.find(b=>b.id===state.board);
    const category=board?.categories?.find(c=>c.id===state.category);
    const title=board ? board.name+(category?' · '+category.name:state.category==='uncategorized'?' · 未分類':'') : '全部文章';
    $('#article-header').innerHTML=`<header class="article-heading catalogue-heading"><div class="eyebrow">我的閱讀庫 <span>${articles.length} 篇文章</span></div><h1>${esc(title)}</h1>${state.globalQuery?`<div class="subtitle search-summary"><span>搜尋「${esc(state.globalQuery)}」</span><button type="button" class="text-button" data-clear-article-search>清除搜尋</button></div>`:''}</header>`;
    $('#content').innerHTML=articles.length?`<div class="catalogue-list">${articles.map(a=>`<article class="catalogue-card"><div class="subtitle"><span>${esc(a.board_name||'看板待確認')}</span><span>整理於 ${esc(a.updated_on)}</span></div><div class="title-share-row"><h2><a class="stretched-link" href="${esc(articleHash(a.post_id))}">${esc(a.title)}</a></h2>${shareButton('/p/'+a.post_id+'/')}</div><div class="subtitle"><span>♡ ${unknown(a.likes)}</span><span>${a.slots} 個留言</span>${a.status==='可閱讀'?'':`<span>${esc(a.status)}</span>`}</div></article>`).join('')}</div>`:'<div class="paper empty">沒有符合的文章，請調整搜尋或分類。</div>';
    document.title=title+'｜爬聞 Crawwl';
    window.scrollTo(0,0);
  }
  function articleHash(id, floor) {
    const hash = new URLSearchParams({post:id});
    if (floor) hash.set('floor', floor);
    return '#' + hash;
  }
  function navigate(id,floor) {const value=articleHash(id,floor);if(location.hash===value)route();else location.hash=value;}
  function setFloorHash(floor) {const params=new URLSearchParams({post:state.article.post_id});if(floor)params.set('floor',floor);history.pushState(null,'','#'+params);}
  function authorHTML(author, fallback, isOP=false) {
    const a=author||{}, name=a.label||fallback||'作者資訊未收集';
    const handle=a.handle?.replace(/^@/,'');
    return `<div class="author-line"><span class="avatar ${isOP?'op':''}" aria-hidden="true">${esc(isOP?'原':Array.from(name.replace(/^OP-/,''))[0])}</span><div><div class="author-name">${handle?`<button data-about="${esc(handle)}">${esc(name)}</button>`:esc(name)}${isOP?'<span class="op-badge">原作者</span>':''}</div>${handle?`<div class="author-detail">@${esc(handle)} · <button class="text-button" data-about="${esc(handle)}">About</button></div>`:''}</div></div>`;
  }
  function renderHeader() {
    const a=state.article,d=state.data;
    $('#article-header').innerHTML=`<header class="article-heading"><div class="eyebrow"><span><a href="#library">全部文章</a> <span class="dot">／</span> ${esc(a.board_name||'看板待確認')}</span><span class="heading-actions">${link(a.source_url,'Dcard 原頁 ↗')}</span></div><div class="heading-with-share"><h1>${esc(a.title)}</h1>${shareButton('/p/'+a.post_id+'/')}</div><div class="article-meta-row"><div class="subtitle"><span>${d.post.date_display?'發布於 '+esc(d.post.date_display):'發布時間未收集'}${!d.post.date_iso&&d.post.date_display?'（年份未知）':''}</span><span class="dot">·</span><span>${d.comments.length} 個留言</span><span class="dot">·</span><span>快照 ${unknown(d.collection.collected_date)}</span></div><div class="topics">${(a.board_categories||[]).map(id=>`<span class="chip">${esc(catalog.boards?.find(b=>b.id===a.board)?.categories.find(c=>c.id===id)?.name||id)}</span>`).join('')}<button class="text-button" data-manage-board="${esc(a.board)}" data-assign-post="${a.post_id}">整理板內分類</button></div></div><nav class="compact-read-nav" aria-label="閱讀導覽"><a href="#" data-top>文章開頭</a><a href="#" data-comments>留言與回覆</a></nav></header>`;
    $('#tabs').hidden=false;
    $('#outline').innerHTML=`<div class="outline-title">閱讀導覽</div><a href="#" class="outline-link" data-top>↑ 文章開頭</a><a href="#" class="outline-link" data-comments>↓ 留言與回覆</a><div class="outline-title" style="margin-top:28px">前往樓層</div><form class="jump-form"><input name="floor" aria-label="跳到樓層" placeholder="B7-41" required><button>前往</button></form><div class="outline-title" style="margin-top:28px">閱讀偏好</div><button id="font-toggle" class="text-button">${document.body.classList.contains('large')?'切回一般字體':'切換為較大字體'}</button>`;
  }
  function textHTML(text) {
    const q=state.query.trim();
    const highlight = s => {if(!q)return esc(s);const out=[];let from=0,i;while((i=s.toLocaleLowerCase().indexOf(q.toLocaleLowerCase(),from))>=0){out.push(esc(s.slice(from,i)),`<mark>${esc(s.slice(i,i+q.length))}</mark>`);from=i+q.length;}out.push(esc(s.slice(from)));return out.join('');};
    return String(text||'').split(/(B\d+(?:-\d+)?|https?:\/\/[^\s<>]+)/g).map(part=> {
      if(/^B\d+(?:-\d+)?$/.test(part)&&state.data.comments.some(c=>c.floor===part))return `<button class="ref-link" data-jump="${part}">${highlight(part)}</button>`;
      if(/^https?:\/\//.test(part))return `<a href="${esc(safeURL(part))}" rel="noreferrer noopener" target="_blank">${highlight(part)}</a>`;
      return highlight(part);
    }).join('');
  }
  const editedLabel = value => value===true?'頁面標示已編輯':value===false?'本次未見編輯標記':'編輯狀態未收集';
  function linkCardHTML(entry,assets) {
    const url=new URL(entry.url,location.href),host=url.hostname;
    const parts=String(entry.text||entry.label||'').trim().split(/\n\s*\n/).filter(Boolean);
    const label=parts.shift();
    const title=label&&label!==entry.url?label:host;
    if(parts.length&&parts.at(-1).replace(/^www\./,'')===host.replace(/^www\./,''))parts.pop();
    const summary=parts.join(' ');
    const icon=assets.find(isPreviewIcon);
    const thumb=assets.find(item=>!isPreviewIcon(item));
    const img=(asset,cls)=>asset?`<img class="${cls}" src="${esc(safeURL(asset.local_path))}" alt="" loading="lazy">`:'';
    return `<a class="link-card" href="${esc(url.href)}" target="_blank" rel="noreferrer noopener"><span class="link-card-copy"><strong>${esc(title)}</strong>${summary?`<span class="link-card-summary">${esc(summary)}</span>`:''}<span class="link-card-domain">${img(icon,'link-card-icon')}${esc(host)} <span aria-hidden="true">↗</span></span></span>${img(thumb,'link-card-thumbnail')}</a>`;
  }
  function isPreviewIcon(item) {
    try {
      const proxy=new URL(item.url,location.href),source=new URL(proxy.searchParams.get('url')||proxy.href);
      return /(?:favicon|icons?[/.-]|\.ico$)/i.test(source.pathname);
    } catch {return /\.ico$/i.test(item.local_path);}
  }
  function isLinkPreview(item) {
    if(!item||typeof item!=='object')return false;
    if(item.description?.startsWith('外連預覽'))return true;
    try {return new URL(item.url,location.href).hostname==='link-meta.dcard.tw';} catch {return false;}
  }
  function savedPollQuote(c) {
    // Older snapshots flatten the Dcard embed into lines, links and images.
    const pattern = /^([^\r\n]+) Forum\r?\n([^\r\n]+)\r?\n(\d{1,2}\/\d{1,2}\/\d{2,4})\r?\n([^\r\n]+)\r?\n((?:[^\r\n]+\r?\n\d{1,3}%\r?\n){2,})([\d,]+) votes\s*・[ \t]*Poll is closed\r?$/m;
    const match = c.text?.match(pattern);
    if (!match) return null;
    const [block, board, author, date, title, choices, total] = match;
    const links = c.links || [];
    const source = links.find(entry => entry.text === date && /^https:\/\/(?:www\.)?dcard\.tw\/f\/[\w-]+\/p\/\d+(?:[?#].*)?$/.test(entry.url));
    if (!source) return null;
    const boardURL = source.url.split('/p/')[0];
    if (!links.some(entry => entry.url === boardURL && entry.text === board + ' Forum')) return null;

    const lines = choices.trimEnd().split(/\r?\n/);
    const options = [];
    for (let i = 0; i < lines.length; i += 2) {
      const percent = Number.parseInt(lines[i + 1], 10);
      if (percent > 100) return null;
      options.push({name: lines[i], percent});
    }
    const votes = Number(total.replace(/,/g, ''));
    if (!Number.isSafeInteger(votes)) return null;

    const media = c.media || [];
    const imageFor = label => media.find(item => item?.kind === 'image' && item.description === label);
    const icon = imageFor(board);
    const avatar = imageFor(author);
    return {
      source, board, author, date, title, options, votes, icon,
      before: c.text.slice(0, match.index).trimEnd(),
      after: c.text.slice(match.index + block.length).trimStart(),
      links: links.filter(entry => entry !== source && !(entry.url === boardURL && (!entry.text || entry.text === board + ' Forum'))),
      media: media.filter(item => item !== icon && item !== avatar),
    };
  }
  function pollQuoteHTML(quote) {
    const icon = quote.icon?.local_path
      ? '<img class="poll-quote-icon" src="' + esc(safeURL(quote.icon.local_path)) + '" alt="" loading="lazy">' : '';
    const options = quote.options.map(({name, percent}) =>
      '<span class="poll-quote-option"><span>' + esc(name) + '</span><strong>' + percent + '%</strong>' +
      '<span class="poll-quote-track" aria-hidden="true"><span style="width:' + percent + '%"></span></span></span>'
    ).join('');
    return '<a class="poll-quote" href="' + esc(safeURL(quote.source.url)) + '" target="_blank" rel="noreferrer noopener">' +
      '<span class="poll-quote-meta">' + icon + '<span>引用投票 · ' + esc(quote.board) + '</span></span>' +
      '<span class="poll-quote-title">' + esc(quote.title) + '</span>' +
      '<span class="poll-quote-meta">' + esc(quote.author) + ' · ' + esc(quote.date) + '</span>' + options +
      '<span class="poll-quote-footer"><span>' + quote.votes.toLocaleString('zh-TW') + ' 票 · 投票已截止</span>' +
      '<span>查看 Dcard 原文 ↗</span></span></a>';
  }
  function commentContentHTML(c) {
    const quote = c.status === 'readable' ? savedPollQuote(c) : null;
    const text = c.status === 'deleted' ? '<span class="author-detail">此留言已刪除，保留原樓層位置。</span>'
      : c.status === 'unavailable' ? '<span class="author-detail">此位置無法讀取，原因見收集紀錄。</span>'
      : textHTML(quote ? quote.before : c.text);
    const expanded = state.textExpanded.has(c.floor);
    const body = text ? '<div class="comment-text collapsible ' + (expanded || state.query.trim() ? 'expanded' : '') +
      '" data-text-floor="' + c.floor + '">' + text + '</div>' +
      '<button class="expand-text" hidden data-expand-text="' + c.floor + '" aria-expanded="' + expanded +
      '">' + (expanded ? '收合留言 ↑' : '展開全文 ↓') + '</button>' : '';
    const after = quote?.after ? '<div class="comment-text">' + textHTML(quote.after) + '</div>' : '';
    return body + (quote ? pollQuoteHTML(quote) + after : '') + mediaHTML(quote ? {...c, links: quote.links, media: quote.media} : c);
  }
  function mediaHTML(c) {
    const media=(c.media||[]).filter(item=>!isLinkPreview(item)).map(item=> {
      if(typeof item==='string')return `<div class="media-note">${item==='sticker'?'貼圖':'圖片'} · 原媒體未下載${c.media_notes?'；'+esc(c.media_notes):''}</div>`;
      return `<div class="media-note">${esc(({image:'圖片',sticker:'貼圖',video:'影片'})[item.kind]||item.kind||'媒體')} · ${esc(({downloaded:'已保存',unavailable:'無法取得',link_only:'僅存連結'})[item.status]||item.status||'狀態未收集')}${item.local_path&&['image','sticker'].includes(item.kind)?`<img loading="lazy" alt="${esc(item.description||'來源附圖')}" src="${esc(safeURL(item.local_path))}">`:''}${item.description?'<br>'+esc(item.description):''}${item.url?'<br>'+link(item.url,'查看媒體來源 ↗'):''}</div>`;
    }).join('');
    const links=(c.links||[]).filter(x=>/^https?:\/\//i.test(x.url||'')&&!/\/b\/[\d-]+$/.test(x.url||'')).filter(x=>{try{return Boolean(new URL(x.url).hostname);}catch{return false;}});
    const rich=links.filter(x=>/\n\s*\n/.test(x.text||''));
    const assets=(c.media||[]).filter(item=>isLinkPreview(item)&&item.local_path);
    const previewLink=rich.length===1?rich[0]:links.length===1?links[0]:null;
    return media+links.map(x=>linkCardHTML(x,x===previewLink?assets:[])).join('');
  }
  function editHistoryHTML(history) {
    const versions=Array.isArray(history)?history:history?.versions;
    if(!versions?.length)return '<p>原頁可見已編輯標記，歷次版本未取得。</p>';
    return `<p class="author-detail">依原頁順序保存，共 ${versions.length} 個版本${history.observed_at?' · 觀察於 '+esc(history.observed_at):''}。</p><ol class="edit-versions">${versions.map((v,i)=>`<li><div class="edit-version-date">版本 ${i+1} · ${unknown(v.date_display)}${v.date_display&&!v.date_iso?' · 年份未知':''}</div><div class="edit-version-text">${textHTML(v.text)}</div>${v.media?.length?mediaHTML(v):'<p class="author-detail">此版本未見附圖或貼圖。</p>'}</li>`).join('')}</ol>`;
  }
  function commentHTML(c, context=false) {
    const a=c.analysis;
    const refs=c.reply_references||a?.reply_references||[];
    return `<article class="comment ${c.parent&&state.view==='thread'?'reply':''}" id="floor-${c.floor}" data-floor="${c.floor}"><div class="comment-head">${authorHTML(c.author,c.author_label,c.is_op)}<a class="floor" href="#post=${state.article.post_id}&floor=${c.floor}" data-jump="${c.floor}">${c.floor}</a></div>${context?'<div class="badged">父層脈絡 · 本則不計入本頁則數</div>':''}${c.parent?`<div class="reply-context">回覆串：<button class="text-button" data-jump="${c.parent}">${c.parent}</button>${refs.length?'　文內提及 '+refs.map(f=>`<button class="text-button" data-jump="${esc(f)}">${esc(f)}</button>`).join('、'):''}</div>`:''}${commentContentHTML(c)}<div class="comment-foot"><span class="likes">♡ ${unknown(c.likes)}</span><span>${unknown(c.date_display)}${c.date_display&&!c.date_iso?' · 年份未知':''}</span>${c.edited===true?'<span>已編輯</span>':''}${link(c.url||c.source_url||state.article.source_url,'原頁 ↗')}<button class="text-button" data-copy="${c.floor}">複製位置</button></div>${a?`<details class="analysis-detail"><summary>AI 論點筆記 · ${esc(a.category||'未分類')}</summary><div class="analysis-body"><strong>留言轉述</strong><p>${esc(a.substantive_paraphrase||'未取入論點分析；原文仍完整保留。')}</p><strong>AI 分析</strong><p>${esc(a.analysis_note)}</p><p class="author-detail">${state.data.analysis_metadata?.analysis_date?`AI 分析日期：${esc(state.data.analysis_metadata.analysis_date)}。${esc(state.data.analysis_metadata.verification_scope||'查證範圍見完整報告。')}`:'這是既有分析；未於本輪重新查證。'}不代表原作者或使用者立場。</p></div></details>`:''}${c.edited===true?`<details class="analysis-detail"><summary>編輯紀錄</summary><div class="analysis-body">${editHistoryHTML(c.edit_history)}</div></details>`:''}</article>`;
  }
  function matches(c) {
    const q=state.query.trim().toLocaleLowerCase();
    return (!q||[c.floor,c.text,c.author_label,c.author?.label,c.author?.handle,c.analysis?.substantive_paraphrase,c.analysis?.analysis_note].join(' ').toLocaleLowerCase().includes(q)) && (!state.op||c.is_op) && (!state.substantive||c.analysis?.included_in_argument_analysis) && (!state.categoryFilter||c.analysis?.category===state.categoryFilter);
  }
  function compare(a,b) {
    const fallback=()=>natural(a.floor,b.floor);
    if(state.sort==='likes')return (b.likes??-1)-(a.likes??-1)||fallback();
    if(state.sort==='floor-desc')return -fallback();
    if(state.sort==='date-asc'||state.sort==='date-desc') {
      const key = c=>{if(c.date_iso)return '1'+c.date_iso;const m=(c.date_display||'').match(/^(\d+)\/(\d+) (\d+):(\d+)/);return m?'0'+m.slice(1).map(s=>s.padStart(2,'0')).join(''):null;};
      const x=key(a),y=key(b);if(!x||!y)return x?-1:y?1:fallback();return x.localeCompare(y)*(state.sort==='date-desc'?-1:1)||fallback();
    }
    return fallback();
  }
  function measureText() {
    document.querySelectorAll('[data-text-floor]').forEach(node=>{
      const floor=node.dataset.textFloor,expanded=state.textExpanded.has(floor),clipped=node.scrollHeight>node.clientHeight+2;
      node.classList.toggle('clipped',clipped);
      const button=document.querySelector(`[data-expand-text="${floor}"]`);
      if(button)button.hidden=Boolean(state.query.trim())||(!clipped&&!expanded);
    });
  }
  // Thread pages follow the same preorder as the rendered branches. Ancestors are
  // added as labelled context; only matching positions consume the page quota.
  function orderedComments() {
    if(state.view==='flat')return state.data.comments.filter(matches).sort(compare);
    const byParent=new Map();
    for(const c of state.data.comments){const key=c.parent||'';if(!byParent.has(key))byParent.set(key,[]);byParent.get(key).push(c);}
    const visit=parent=>(byParent.get(parent)||[]).slice().sort(compare).flatMap(c=>[c,...visit(c.floor)]);
    return visit('').filter(matches);
  }
  // The requested count is a minimum target. Close a page only after its
  // current root thread is complete, so even very long threads stay together.
  function commentPages() {
    const ordered=orderedComments(),byFloor=new Map(state.data.comments.map(c=>[c.floor,c])),groups=new Map();
    for(const c of ordered){let root=c;while(root.parent)root=byFloor.get(root.parent);if(!groups.has(root.floor))groups.set(root.floor,[]);groups.get(root.floor).push(c);}
    const pages=[];let page=[];
    for(const group of groups.values()){page.push(...group);if(page.length>=state.pageSize){pages.push(page);page=[];}}
    if(page.length||!pages.length)pages.push(page);
    return state.view==='flat'?pages.map(p=>p.slice().sort(compare)):pages;
  }
  function paginationHTML(total,position) {
    const pages=state.pageCount;
    if(pages<=1)return '';
    return `<nav class="pagination" aria-label="留言分頁${position==='top'?'（上方）':'（下方）'}"><button data-page="${state.page-1}" ${state.page===1?'disabled':''}>← 上一頁</button><form class="page-form"><label>第 <input type="number" name="page" aria-label="前往頁碼${position==='top'?'（上方）':'（下方）'}" min="1" max="${pages}" step="1" value="${state.page}" required> / ${pages} 頁</label><button class="text-button">前往</button></form><button data-page="${state.page+1}" ${state.page===pages?'disabled':''}>下一頁 →</button></nav>`;
  }
  function renderComments() {
    const all=state.data.comments,pages=commentPages(),matched=pages.flat();
    state.pageCount=pages.length;state.page=Math.max(1,Math.min(state.page,state.pageCount));
    navigationPages=new Map(pages.flatMap((p,i)=>p.map(c=>[c.floor,i+1])));
    const offset=pages.slice(0,state.page-1).reduce((sum,p)=>sum+p.length,0),pageComments=pages[state.page-1],ids=new Set(pageComments.map(c=>c.floor));
    let html='',contextCount=0;
    if(state.view==='flat')html=pageComments.map(c=>`<div class="thread">${commentHTML(c)}</div>`).join('');
    else {
      const byFloor=new Map(all.map(c=>[c.floor,c])),visible=new Set(ids),byParent=new Map();
      for(const c of pageComments){let parent=c.parent;while(parent&&!visible.has(parent)){visible.add(parent);parent=byFloor.get(parent)?.parent;}}
      contextCount=visible.size-ids.size;
      for(const c of all){if(!visible.has(c.floor))continue;const key=c.parent||'';if(!byParent.has(key))byParent.set(key,[]);byParent.get(key).push(c);}
      const branch=parent=>(byParent.get(parent)||[]).slice().sort(compare).map(c=>commentHTML(c,!ids.has(c.floor))+branch(c.floor)).join('');
      html=(byParent.get('')||[]).slice().sort(compare).map(c=>`<section class="thread" aria-label="${c.floor} 回覆串">${commentHTML(c,!ids.has(c.floor))}${branch(c.floor)}</section>`).join('');
    }
    $('#thread-results').innerHTML=html||'<div class="paper empty">沒有符合的留言。<br><button class="text-button" data-reset>清除篩選</button></div>';
    document.querySelectorAll('[data-pagination]').forEach(node=>{node.innerHTML=paginationHTML(matched.length,node.dataset.pagination);});
    measureText();
    $('#result-count').textContent=`符合 ${matched.length} / ${all.length} 個位置 · 本頁 ${matched.length?offset+1:0}–${offset+pageComments.length}${contextCount?' · 另附 '+contextCount+' 則父層脈絡（不計入每頁則數）':''}`;
    $('#sort-note').textContent=state.sort.startsWith('date')?'無年份的日期僅比較顯示月日；不推測跨年先後。':state.pageCount>1?'每頁保留完整回覆串。':'';
    renderFloorNavigator(matched);
  }
  function applyPageSize() {
    const el=$('#comments-per-page'),n=Number(el.value);if(!Number.isInteger(n)||n<1||n>1000){el.value=state.pageSize;toast('每頁留言數請輸入1至1000的整數。');return;}const anchor=commentPages()[state.page-1]?.[0]?.floor;state.pageSize=n;state.page=Math.max(1,commentPages().findIndex(p=>p.some(c=>c.floor===anchor))+1);try{localStorage.setItem('liubai-comments-per-page',n);}catch{}renderComments();
  }
  function changePage(page) {
    state.page=page;renderComments();setFloorHash(null);
    $('#comments-start').scrollIntoView({block:'start',behavior:'instant'});
  }
  function renderFloorNavigator(comments) {
    navigationComments=comments;
    floorNavigator.hidden=state.tab!=='read'||!comments.length;
    if(floorNavigator.hidden)return;
    previewIndex=Math.min(previewIndex,comments.length-1);
    const count=comments.length,byFloor=new Map(state.data.comments.map(c=>[c.floor,c]));
    const idleLength=c=>{let depth=0,parent=c.parent;while(parent){depth++;parent=byFloor.get(parent)?.parent;}return depth===0?14:depth===1?8:6;};
    floorNavigator.innerHTML=`<div class="floor-preview" id="floor-preview" hidden><div class="preview-meta"></div><p class="preview-text"></p><button class="text-button" data-preview-jump>前往此樓 →</button></div><div class="floor-scrubber" role="slider" tabindex="0" aria-label="預覽留言樓層；方向鍵選樓，Enter前往" aria-controls="thread-results" aria-valuemin="1" aria-valuemax="${comments.length}" aria-valuenow="1" aria-orientation="vertical"><div class="floor-ticks" aria-hidden="true">${Array.from({length:count},(_,i)=>`<i style="top:${count===1?50:i/(count-1)*100}%;--tick-idle:${idleLength(comments[i])}px" data-idle="${idleLength(comments[i])}"></i>`).join('')}<b class="floor-current"></b><b class="floor-hover" hidden></b></div><span class="scrubber-label">樓層</span></div>`;
    requestAnimationFrame(updateCurrentFloor);
  }
  function previewFloor(index) {
    if(!navigationComments.length)return;
    previewIndex=Math.max(0,Math.min(index,navigationComments.length-1));
    const c=navigationComments[previewIndex],card=$('#floor-preview'),slider=$('.floor-scrubber');
    card.hidden=false;
    card.querySelector('.preview-meta').textContent=`${c.floor} · ${c.parent?'回覆 '+c.parent:'主樓'} · ${c.author?.label||c.author_label||'作者未收集'}${c.is_op?' · 原作者':''} · 第 ${navigationPages.get(c.floor)} 頁`;
    card.querySelector('.preview-text').textContent=c.status==='deleted'?'此留言已刪除，保留原樓層位置。':c.status==='unavailable'?'此樓層無法讀取。':c.text||'本則為媒體留言，點擊前往查看。';
    slider.setAttribute('aria-valuenow',previewIndex+1);slider.setAttribute('aria-valuetext',c.floor);
    const ratio=navigationComments.length===1?50:previewIndex/(navigationComments.length-1)*100;
    card.style.top=`clamp(0px, ${ratio}%, calc(100% - 190px))`;
    const ticks=[...floorNavigator.querySelectorAll('.floor-ticks i')],focusTick=Math.round(ratio/100*(ticks.length-1));
    ticks.forEach((tick,i)=>tick.style.setProperty('--tick-width',Math.max(Number(tick.dataset.idle),34-Math.abs(i-focusTick)*6)+'px'));
    const marker=$('.floor-hover');marker.hidden=false;marker.style.top=ratio+'%';
  }
  function hideFloorPreview() {floorNavigator.querySelectorAll('.floor-ticks i').forEach(tick=>tick.style.removeProperty('--tick-width'));const card=$('#floor-preview');if(card)card.hidden=true;const marker=$('.floor-hover');if(marker)marker.hidden=true;}
  function indexAtPointer(e) {const r=$('.floor-ticks').getBoundingClientRect();return Math.round(Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))*(navigationComments.length-1));}
  function updateCurrentFloor() {
    if(floorNavigator.hidden||state.tab!=='read')return;
    const floors=new Set(navigationComments.map(c=>c.floor));
    const comments=[...document.querySelectorAll('#thread-results .comment')].filter(c=>floors.has(c.dataset.floor));
    const line=Math.min(window.innerHeight*.35,250);
    const current=comments.find(c=>c.getBoundingClientRect().bottom>line)||comments.at(-1);
    if(!current)return;
    const index=navigationComments.findIndex(c=>c.floor===current.dataset.floor);
    if(index<0)return;
    const marker=$('.floor-current');marker.style.setProperty('--tick-idle',floorNavigator.querySelectorAll('.floor-ticks i')[index]?.dataset.idle+'px');marker.style.top=(navigationComments.length===1?50:index/(navigationComments.length-1)*100)+'%';
    $('.scrubber-label').textContent=current.dataset.floor;
  }
  floorNavigator.addEventListener('pointermove',e=>{if(e.target.closest('.floor-scrubber'))previewFloor(indexAtPointer(e));});
  floorNavigator.addEventListener('pointerdown',e=>{if(e.target.closest('.floor-scrubber')){previewFloor(indexAtPointer(e));if(e.pointerType!=='mouse'){e.preventDefault();e.target.closest('.floor-scrubber').setPointerCapture(e.pointerId);}}});
  floorNavigator.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse'&&e.target.closest('.floor-scrubber')){jump(navigationComments[indexAtPointer(e)].floor);}});
  floorNavigator.addEventListener('pointercancel',hideFloorPreview);
  floorNavigator.addEventListener('click',e=>{if(e.target.closest('.floor-scrubber')&&e.pointerType!=='touch')jump(navigationComments[indexAtPointer(e)].floor);else if(e.target.closest('[data-preview-jump]'))jump(navigationComments[previewIndex].floor);});
  floorNavigator.addEventListener('pointerleave',()=>{if(!floorNavigator.contains(document.activeElement))hideFloorPreview();});
  floorNavigator.addEventListener('focusin',e=>{if(e.target.closest('.floor-scrubber'))previewFloor(previewIndex);});
  floorNavigator.addEventListener('focusout',e=>{if(!floorNavigator.contains(e.relatedTarget))hideFloorPreview();});
  floorNavigator.addEventListener('keydown',e=>{
    if(e.key==='Escape'){hideFloorPreview();return;}
    if(!e.target.matches('.floor-scrubber'))return;
    const delta={ArrowDown:1,ArrowUp:-1,ArrowRight:1,ArrowLeft:-1,PageDown:10,PageUp:-10}[e.key];
    if(delta!==undefined){e.preventDefault();previewFloor(previewIndex+delta);}
    else if(e.key==='Home'||e.key==='End'){e.preventDefault();previewFloor(e.key==='Home'?0:navigationComments.length-1);}
    else if(e.key==='Enter'||e.key===' '){e.preventDefault();jump(navigationComments[previewIndex].floor);requestAnimationFrame(()=>{$('.floor-scrubber')?.focus();});}
  });
  window.addEventListener('scroll',()=>{if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{scrollFrame=null;updateCurrentFloor();});},{passive:true});
  function renderRead() {
    const d=state.data,p=d.post;
    const categories=[...new Set(d.comments.map(c=>c.analysis?.category).filter(Boolean))];
    $('#content').innerHTML=`<article class="paper" id="original-post">${authorHTML(p.author,p.author_label||'作者資訊未收集',true)}<div class="post-text">${textHTML(p.text)}</div>${mediaHTML(p)}<div class="hashtags">${p.hashtags===null?'<span class="author-detail">Hashtag 未收集</span>':p.hashtags.map(t=>'<span>#'+esc(t.replace(/^#/,''))+'</span>').join('')||'<span class="author-detail">本次未見 Hashtag</span>'}</div><div class="post-metadata"><span>♡ ${unknown(p.likes)}</span><span>瀏覽 ${unknown(p.views_display)}</span><span>${editedLabel(p.edited)}</span></div>${d.collection.complete===false?'<div class="notice">部分收集 · 仍有未讀範圍，請查看收集紀錄。</div>':''}${p.edited===true?`<details class="analysis-detail"><summary>文章編輯紀錄</summary><p>${editHistoryHTML(p.edit_history)}</p></details>`:''}</article><div class="notice">保存的是收集時的可見內容。日期未顯示年份時保留原樣；按讚、瀏覽與 About 各自對應其觀察時間。</div><div class="comments-title" id="comments-start"><h2>留言與回覆</h2><span>${d.comments.filter(c=>c.status==='readable').length} 則可讀 · ${d.comments.filter(c=>c.status==='deleted').length} 處刪除</span></div><section class="paper controls" aria-label="留言搜尋與排序"><div class="control-top"><input id="comment-search" type="search" aria-label="搜尋留言" placeholder="搜尋全文、樓層、學校、卡稱或分析筆記" value="${esc(state.query)}"><select id="comment-sort" aria-label="留言排序"><option value="floor">樓層由小到大</option><option value="floor-desc">樓層由大到小</option><option value="likes">按讚數由多到少</option><option value="date-asc">顯示日期由舊到新</option><option value="date-desc">顯示日期由新到舊</option></select><div class="view-switch"><button data-view="thread" class="${state.view==='thread'?'active':''}" aria-pressed="${state.view==='thread'}">回覆串</button><button data-view="flat" class="${state.view==='flat'?'active':''}" aria-pressed="${state.view==='flat'}">平鋪</button></div></div><div class="filters"><label><input id="only-op" type="checkbox" ${state.op?'checked':''}>只看原作者</label><label><input id="only-substantive" type="checkbox" ${state.substantive?'checked':''}>納入論點分析</label><label>論點類型 <select id="analysis-category" aria-label="論點類型"><option value="">全部</option>${categories.map(c=>`<option ${state.categoryFilter===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label><form class="page-size-form"><label class="page-size-label">每頁至少 <input id="comments-per-page" type="number" min="1" max="1000" step="1" value="${state.pageSize}" list="page-size-options" aria-label="每頁留言數" required> 則</label><button class="text-button">套用</button></form><datalist id="page-size-options"><option value="25"><option value="50"><option value="100"><option value="200"><option value="500"></datalist><button class="text-button" data-reset>重設</button><form class="jump-mobile"><input name="floor" aria-label="行動版跳到樓層" placeholder="B7-41" required><button>跳樓</button></form></div></section><div class="result-line"><span id="result-count" role="status"></span><span id="sort-note"></span></div><div data-pagination="top"></div><div id="thread-results"></div><div data-pagination="bottom"></div>`;
    $('#comment-sort').value=state.sort;
    renderComments();
  }
  function renderRecord() {
    const d=state.data,c=d.collection,s=d.supplement;
    const profileEntries=Object.entries(d.profiles||{});
    $('#content').innerHTML=`<section class="paper records"><h2>資料與收集紀錄</h2><dl><dt>文章 ID</dt><dd>${d.post_id}</dd><dt>留言快照</dt><dd>${unknown(c.collected_at||c.collected_date)} ${unknown(c.timezone)}</dd><dt>收集方法</dt><dd>${unknown(c.method)}</dd><dt>補充欄位觀察</dt><dd>${unknown(s.observed_at)} ${s.timezone?esc(s.timezone):''}</dd><dt>補查範圍</dt><dd>${unknown(s.coverage)}</dd><dt>文章發布時間</dt><dd>${unknown(d.post.date_display)}${!d.post.date_iso?'；完整年份未取得':''}</dd><dt>文章編輯狀態</dt><dd>${editedLabel(d.post.edited)}</dd></dl><h3>快照範圍</h3><pre>${esc(JSON.stringify(c.coverage,null,2))}</pre>${c.batches?'<h3>分批收集進度</h3><pre>'+esc(JSON.stringify(c.batches,null,2))+'</pre>':''}<h3>限制與未取得內容</h3><ul>${[...(c.limitations||[]),...(s.limitations||[])].map(t=>'<li>'+esc(t)+'</li>').join('')}</ul><h3>卡稱 About</h3>${profileEntries.length?profileEntries.map(([handle,p])=>`<p><button class="text-button" data-about="${esc(handle)}">${esc(p.display_name||handle)} @${esc(handle)} · 查看 About</button></p>`).join(''):'<p>尚未取得可核對的卡稱 About。</p>'}<h3>原始資料與既有成果</h3>${d.source_paths.map(p=>link(p,p,'file-link')).join('')}${d.artifacts.map(a=>link(a.path,a.role==='report'?'完整論點分析報告':a.role==='comment_table'?'逐則整理 CSV':'完整留言與分析 JSON','file-link')).join('')}<p>原文、AI 分析、使用者觀點分開保存；本機檢查不代表已重新查證網站或報告結論。</p></section>`;
  }
  function fitAnalysisReport(frame) {
    frame.addEventListener('load',()=>{
      if(!frame.isConnected)return;
      try {
        const doc=frame.contentDocument;
        if(!doc?.body)return;
        const typography=doc.createElement('style');
        doc.documentElement.style.setProperty('--crawwl-reader-font',getComputedStyle(document.body).fontFamily);
        typography.textContent='body{font-family:var(--crawwl-reader-font)!important;font-size:16px!important;line-height:28px!important;color:#465b67}h1,h2,h3,h4{font-family:var(--crawwl-reader-font)!important;font-weight:500!important;letter-spacing:0!important}h1{font-size:28px!important;line-height:40px!important}h2{font-size:20px!important;line-height:28px!important}h3,h4{font-size:16px!important;line-height:28px!important}p,li,td,th,dd,dt,blockquote,.lead,.lede{font-size:16px!important;line-height:28px!important}small,figcaption,.eyebrow,.date{font-size:14px!important;line-height:20px!important}@media(max-width:760px){h1{font-size:24px!important;line-height:34px!important}}';
        doc.head.append(typography);
        const resize=()=>{
          if(!frame.isConnected)return;
          const style=frame.contentWindow.getComputedStyle(doc.body);
          const height=doc.body.getBoundingClientRect().height+parseFloat(style.marginTop||0)+parseFloat(style.marginBottom||0);
          frame.style.height=Math.max(240,Math.ceil(height))+'px';
        };
        resize();
        analysisObserver?.disconnect();analysisObserver=new ResizeObserver(resize);analysisObserver.observe(doc.body);
        doc.fonts?.ready.then(resize);
      } catch { /* File-origin restrictions keep the usable scrollable fallback. */ }
    },{once:true});
  }
  function renderTab() {
    analysisObserver?.disconnect();analysisObserver=null;
    floorNavigator.hidden=state.tab!=='read';
    document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===state.tab);if(b.dataset.tab===state.tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    if(state.tab==='read')renderRead();
    else if(state.tab==='record')renderRecord();
    else {
      const report=state.data.artifacts.find(a=>a.role==='report');
      const date=report?.analysis_date||state.data.analysis_metadata?.analysis_date;
      const scope=report?.verification_scope||state.data.analysis_metadata?.verification_scope;
      $('#content').innerHTML=report?`<section class="analysis-report" aria-label="論點分析"><a class="report-open" href="${esc(safeURL(report.path))}" target="_blank" rel="noreferrer noopener" aria-label="另開完整論點分析報告" title="另開完整論點分析報告">↗</a><span class="visually-hidden" id="report-context">${esc(date||'')} ${esc(scope||'查證範圍見報告。')}</span><iframe class="report-frame" title="論點分析報告" aria-describedby="report-context" src="${esc(safeURL(report.path))}"></iframe></section>`:'<div class="paper empty">這篇還沒有獨立分析報告。</div>';
      const frame=$('.analysis-report .report-frame');if(frame)fitAnalysisReport(frame);
    }
  }
  function resetFilters() {state.page=1;state.query='';state.categoryFilter='';state.op=false;state.substantive=false;}
  function jump(floor, updateHash=true) {
    floor=String(floor).trim().toUpperCase();if(/^\d/.test(floor))floor='B'+floor;
    const c=state.data?.comments.find(c=>c.floor===floor);
    if(!c){toast('沒有收集到這個樓層，請確認樓號。');return;}
    if(!matches(c))resetFilters();
    const parents=new Map(state.data.comments.map(c=>[c.floor,c.parent]));let parent=c.parent;while(parent){state.expanded.add(parent);parent=parents.get(parent);}
    state.page=Math.max(1,commentPages().findIndex(p=>p.some(c=>c.floor===floor))+1);
    state.tab='read';renderTab();
    if(updateHash)setFloorHash(floor);
    requestAnimationFrame(()=>{const target=document.getElementById('floor-'+floor);target?.scrollIntoView({block:'center',behavior:'instant'});target?.classList.add('highlight');});
  }
  function showAbout(handle) {
    const p=state.data.profiles?.[handle];
    $('#about-content').innerHTML=`<h2 id="about-title">關於這個帳號 <span class="author-detail">About</span></h2><div class="avatar">${esc(Array.from(handle)[0].toUpperCase())}</div><div class="account-name">${esc(p?.display_name||state.data.comments.find(c=>c.author?.handle?.replace(/^@/,'')===handle)?.author?.label||handle)}</div><p class="handle">@${esc(handle)}</p>${p?`<dl class="about-grid"><dt>註冊時間</dt><dd>${unknown(p.registration_display)}</dd><dt>驗證狀態</dt><dd>${unknown(p.verification_display)}</dd><dt>帳號所在地</dt><dd>${unknown(p.location_display)}</dd><dt>簡介</dt><dd>${unknown(p.bio)}</dd></dl><div class="about-source"><p>觀察時間：${esc(p.observed_at)}。${link(p.source_url,'查看帳號原頁 ↗')}</p><p>這是平台當時顯示的帳號資訊，會隨時間變動；不據此推定本人身分或立場。</p>${p.limitations?'<p>'+esc(p.limitations)+'</p>':''}</div>`:'<div class="notice">About 為選填，本篇未收集；需要時可另行要求。保留卡稱與來源，不推測註冊、驗證或所在地。</div>'}`;
    $('#about-dialog').showModal();
  }
  function showCategories(boardId, postId, selection) {
    const board=catalog.boards?.find(b=>b.id===boardId);if(!board)return;
    const dialog=$('#category-dialog');dialog.dataset.board=boardId;dialog.dataset.postId=postId||'';
    if (!canEditCategories) {
      $('#category-content').innerHTML=`<h2 id="category-title">${esc(board.name)} · 板內分類</h2><p>${board.categories.map(c=>esc(c.name)).join('、')||'尚無子分類'}</p><div class="notice">此版本提供閱讀與搜尋。要新增、改名或調整分類，請在電腦啟動本機閱讀庫，修改後再更新雲端版本。</div>`;
      if(!dialog.open)dialog.showModal();
      return;
    }
    const selected=selection||new Set(catalog.articles.find(a=>a.post_id===postId)?.board_categories||[]);
    $('#category-content').innerHTML=`<h2 id="category-title">${esc(board.name)} · 板內分類</h2><p class="category-help">${postId?'勾選這篇文章所屬的分類，可複選。':'可新增、改名或移除這個看板的子分類。'}</p><div class="category-editor">${board.categories.map(c=>`<div class="category-row">${postId?`<input type="checkbox" name="article-category" aria-label="歸入${esc(c.name)}" value="${esc(c.id)}" ${selected.has(c.id)?'checked':''}>`:''}<input class="category-name-input" aria-label="${esc(c.name)}分類名稱" data-category-name="${esc(c.id)}" value="${esc(c.name)}" maxlength="40"><button class="text-button" data-rename-category="${esc(c.id)}">改名</button><button class="text-button" data-delete-category="${esc(c.id)}">移除</button></div>`).join('')||'<p>這個看板還沒有子分類。</p>'}</div><form id="new-category-form" class="new-category-form"><input name="name" aria-label="新分類名稱" placeholder="新增板內分類" maxlength="40" required><button class="primary-button">新增</button></form>${postId?'<button id="save-article-categories" class="primary-button save-categories">儲存文章分類</button>':''}<p class="category-help">分類存回工作區，並保留修改前的設定。文章原文與來源不受影響。</p>${location.protocol==='file:'?'<div class="notice">檔案版可閱讀；編輯分類請啟動本機網址，方法見工作區 README。</div>':''}`;
    if(!dialog.open)dialog.showModal();
  }
  const selectedCategories = ()=>new Set([...document.querySelectorAll('[name="article-category"]:checked')].map(x=>x.value));
  async function mutateCategory(payload, selection) {
    if(!canEditCategories){toast('請在本機網址開啟閱讀庫，才能把分類存回工作區。');return false;}
    try {
      const response=await fetch('/api/classification',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'分類無法儲存');
      catalog.boards=data.boards;
      for(const update of data.articles){const article=catalog.articles.find(a=>a.post_id===update.post_id);if(article)article.board_categories=update.board_categories;}
      if(state.category!=='all'&&state.category!=='uncategorized'&&!catalog.boards.find(b=>b.id===state.board)?.categories.some(c=>c.id===state.category))state.category='all';
      renderLibrary();if(state.article&&state.data)renderHeader();
      const dialog=$('#category-dialog');if(dialog.open)showCategories(dialog.dataset.board,dialog.dataset.postId,selection);
      toast('分類已存回工作區');return true;
    }catch(error){toast(error.message||'無法連線，請確認本機閱讀庫服務仍在執行。');return false;}
  }
  function renderEssenceNavigation(id) {
    const recent=[...essence].sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||''))||natural(a.title,b.title)).slice(0,5);
    $('#essence-topics').innerHTML=recent.map(entry=>`<a class="category essence-recent" href="#essence/${esc(entry.id)}"${entry.id===id?' aria-current="page"':''}><span>${esc(entry.title)}</span><time datetime="${esc(entry.updated)}">${esc(entry.updated)}</time></a>`).join('')+'<a class="essence-more" href="#essence">更多</a>';
  }
  function setReaderView(inEssence) {
    document.body.classList.toggle('in-essence', inEssence);
    $('#article-sidebar').hidden = false;
    $('#essence-accordion').hidden = !essence.length;
    if (inEssence) {essenceLink.setAttribute('aria-current', 'true');essenceLink.querySelector('a').setAttribute('aria-current','page');}
    else {essenceLink.removeAttribute('aria-current');essenceLink.querySelector('a').removeAttribute('aria-current');}
    renderEssenceNavigation();
  }
  function essenceSources(sources) {
    return sources.map(source => source.article_id
      ? `<a href="${esc(articleHash(source.article_id, source.floor))}">${esc(source.label)}</a>`
      : link(source.url, `${source.label} ↗`));
  }
  function essenceItem(item) {
    const sources = essenceSources(item.sources);
    const ratings = (item.confidence ? `<span>可信度 ${esc(item.confidence)}</span>` : '')
      + (item.clarity ? `<span>明確度 ${esc(item.clarity)}</span>` : '');
    return `<div class="essence-item">
      ${item.title ? `<h3>${esc(item.title)}</h3>` : ''}
      ${ratings ? `<p class="essence-ratings">${ratings}</p>` : ''}
      <p class="essence-text">${esc(item.text)}</p>
      ${item.limits ? `<p class="notice essence-limits">${esc(item.limits)}</p>` : ''}
      <div class="essence-references">
        <span aria-hidden="true">來源</span>
        <ul class="essence-sources" aria-label="來源">${sources.map(source => `<li>${source}</li>`).join('')}</ul>
      </div>
    </div>`;
  }
  function essenceTable(section, headingId) {
    return `<div class="essence-table-scroll" role="region" aria-labelledby="${headingId}" tabindex="0">
      <table class="essence-table" aria-labelledby="${headingId}">
        <thead><tr>${section.columns.map(column => `<th scope="col">${esc(column)}</th>`).join('')}</tr></thead>
        <tbody>${section.items.map(({cells, sources}) => `<tr>
          <th scope="row">${esc(cells[0])}</th>
          ${cells.slice(1, -1).map(cell => `<td>${esc(cell)}</td>`).join('')}
          <td>${esc(cells[cells.length - 1])}
            <ul class="essence-sources" aria-label="本列來源">${essenceSources(sources).map(source => `<li>${source}</li>`).join('')}</ul>
          </td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  }
  function renderEssence(id) {
    closeBoardMenu();
    state.article = null;
    state.data = null;
    $('#tabs').hidden = true;
    floorNavigator.hidden = true;
    navigationComments = [];
    navigationPages.clear();
    const topic = essence.find(entry => entry.id === id);
    const sectionLinks = topic?.sections.map((section, index) =>
      `<button type="button" class="outline-link" data-essence-section="${index}">${esc(section.title)}</button>`
    ).join('');
    renderLibrary();
    renderEssenceNavigation(id);
    $('#article-header').innerHTML = `<header class="article-heading essence-heading">
      ${id ? '<a class="essence-back" href="#essence">← 精華</a>' : ''}
      <div class="heading-with-share"><h1>${esc(topic?.title || (id ? '找不到這個主題' : '精華'))}</h1>${!id || topic ? shareButton(topic ? '/e/'+topic.id+'/' : '/e/') : ''}</div>
      ${topic ? `<div class="subtitle">更新於 <time datetime="${esc(topic.updated)}">${esc(topic.updated)}</time></div><p class="essence-text essence-intro">${esc(topic.intro)}</p>` : ''}
      ${topic?.sections.length > 1 ? `<nav class="essence-compact-outline" aria-label="主題段落">${sectionLinks}</nav>` : ''}
    </header>`;
    $('#outline').innerHTML = topic?.sections.length > 1
      ? `<nav aria-label="主題段落"><div class="outline-title">主題段落</div>${sectionLinks}</nav>`
      : '';
    $('#content').innerHTML = topic ? topic.sections.map((section, index) =>
      `<section class="paper essence-section" aria-labelledby="essence-section-${index}">
        <h2 id="essence-section-${index}" tabindex="-1">${esc(section.title)}</h2>
        ${section.columns ? essenceTable(section, `essence-section-${index}`) : section.items.map(essenceItem).join('')}
      </section>`
    ).join('') : (essence.length ? `<div class="essence-list">
      ${essence.map(entry => `<article class="paper essence-card">
        <div class="title-share-row"><h2><a class="stretched-link" href="#essence/${esc(entry.id)}">${esc(entry.title)}</a></h2>${shareButton('/e/'+entry.id+'/')}</div>
        <p class="essence-text">${esc(entry.intro)}</p>
        <span class="subtitle">更新於 <time datetime="${esc(entry.updated)}">${esc(entry.updated)}</time></span>
      </article>`).join('')}
    </div>` : '<p class="paper empty">還沒有精華主題。</p>');
    document.title = (topic ? topic.title + '・精華' : '精華') + '｜爬聞 Crawwl';
    window.scrollTo(0, 0);
  }
  async function route(event) {
    if(location.hash==='#main'&&event)return;
    const token=++routeToken;
    const fromEssence = document.body.classList.contains('in-essence');
    const hash = (location.hash === '#main' ? '' : location.hash) || directRoute || '';
    const essenceRoute = /^#essence(?:\/([^/]*))?$/.exec(hash);
    setReaderView(Boolean(essenceRoute));
    if (essenceRoute) {
      renderEssence(essenceRoute[1]);
      if (event?.type === 'hashchange') $('#main').focus({preventScroll:true});
      return;
    }
    const libraryRoute=/^#library(?:\?(.*))?$/.exec(hash);
    if(!hash||libraryRoute){
      const filters=new URLSearchParams(libraryRoute?.[1]||'');
      state.board=filters.get('board')||'all';state.category=filters.get('category')||'all';
      renderCatalogue();
      if(event?.type==='hashchange')$('#main').focus({preventScroll:true});
      return;
    }
    const params=new URLSearchParams(hash.slice(1));
    const requested=params.get('post');const entry=catalog.articles.find(a=>a.post_id===requested)||catalog.articles[0];
    if(!entry){$('#article-header').innerHTML='<div class="paper empty">閱讀庫尚無上架文章。完成收集後執行上架流程即可加入。</div>';$('#content').innerHTML='';$('#outline').innerHTML='';document.title='爬聞 Crawwl';renderLibrary();return;}
    if(requested&&!catalog.articles.some(a=>a.post_id===requested))toast('此文章尚未上架，已開啟閱讀庫第一篇。');
    const change=state.article?.post_id!==entry.post_id;state.article=entry;renderLibrary();
    try {
      const data=await load(entry);if(token!==routeToken)return;state.data=data;
      if(change){state.tab='read';resetFilters();state.expanded=new Set();state.textExpanded=new Set();state.sort='floor';state.page=1;}
      renderHeader();renderTab();document.title=entry.title+'｜爬聞 Crawwl';
      if (fromEssence && event?.type === 'hashchange') $('#main').focus({preventScroll:true});
      if(params.get('floor'))jump(params.get('floor'),false);else window.scrollTo(0,0);
    }catch(error){if(token===routeToken)$('#content').innerHTML='<div class="paper empty">'+esc(error.message)+'</div>';}
  }
  document.addEventListener('click',async e=> {
    const b=e.target.closest('button,a');if(!b)return;
    if(b.hasAttribute('data-essence-section')){
      const heading = document.getElementById('essence-section-' + b.dataset.essenceSection);
      heading?.focus({preventScroll:true});
      heading?.scrollIntoView({block:'start'});
    }
    else if(b.hasAttribute('data-clear-article-search')){state.globalQuery='';$('#article-search').value='';renderCatalogue();$('#article-search').focus({preventScroll:true});}
    else if(b.dataset.article){e.preventDefault();navigate(b.dataset.article);}
    else if(b.hasAttribute('data-board-menu')){openBoardMenu(b,true);}
    else if(b.dataset.category){selectCategory(b.dataset.board,b.dataset.category);}
    else if(b.dataset.manageBoard){closeBoardMenu();showCategories(b.dataset.manageBoard,b.dataset.assignPost);}
    else if(b.dataset.tab){state.tab=b.dataset.tab;renderTab();}
    else if(b.dataset.jump){e.preventDefault();jump(b.dataset.jump);}
    else if(b.dataset.about){showAbout(b.dataset.about);}
    else if(b.dataset.sharePath){showShare(b.dataset.sharePath);}
    else if(b.id==='copy-share-url'){await copyShareURL();}
    else if(b.dataset.expand){state.expanded.has(b.dataset.expand)?state.expanded.delete(b.dataset.expand):state.expanded.add(b.dataset.expand);renderComments();}
    else if(b.dataset.expandText){const floor=b.dataset.expandText;state.textExpanded.has(floor)?state.textExpanded.delete(floor):state.textExpanded.add(floor);const expanded=state.textExpanded.has(floor);document.querySelector(`[data-text-floor="${floor}"]`)?.classList.toggle('expanded',expanded);b.textContent=expanded?'收合留言 ↑':'展開全文 ↓';b.setAttribute('aria-expanded',expanded);measureText();if(!expanded)b.closest('.comment').scrollIntoView({block:'nearest',behavior:'instant'});}
    else if(b.dataset.view){state.view=b.dataset.view;state.page=1;renderRead();}
    else if(b.hasAttribute('data-page')){changePage(Number(b.dataset.page));}
    else if(b.hasAttribute('data-reset')){resetFilters();renderRead();}
    else if(b.hasAttribute('data-top')){e.preventDefault();state.tab='read';renderTab();setFloorHash(null);window.scrollTo({top:0,behavior:'instant'});}
    else if(b.hasAttribute('data-comments')){e.preventDefault();if(state.tab!=='read'){state.tab='read';renderTab();}$('#comments-start').scrollIntoView({block:'start'});}
    else if(b.dataset.copy){const url=new URL(location.href);url.hash=new URLSearchParams({post:state.article.post_id,floor:b.dataset.copy});try{await navigator.clipboard.writeText(url.href);toast('已複製文章與樓層位置');}catch{toast('此瀏覽器不允許複製，可直接複製網址列。');}}
    else if(b.id==='font-toggle'){document.body.classList.toggle('large');const large=document.body.classList.contains('large');b.textContent=large?'切回一般字體':'切換為較大字體';requestAnimationFrame(measureText);}
    else if(b.dataset.renameCategory){const id=b.dataset.renameCategory;await mutateCategory({action:'rename_category',board:$('#category-dialog').dataset.board,id,name:document.querySelector(`[data-category-name="${id}"]`).value},selectedCategories());}
    else if(b.dataset.deleteCategory){const selected=selectedCategories();selected.delete(b.dataset.deleteCategory);await mutateCategory({action:'delete_category',board:$('#category-dialog').dataset.board,id:b.dataset.deleteCategory},selected);}
    else if(b.id==='save-article-categories'){if(await mutateCategory({action:'assign_article',board:$('#category-dialog').dataset.board,post_id:$('#category-dialog').dataset.postId,categories:[...selectedCategories()]}))$('#category-dialog').close();}
    else if(b.classList.contains('dialog-close')){b.closest('dialog').close();}
  });
  document.addEventListener('submit',async e=>{if(e.target.matches('.page-size-form')){e.preventDefault();applyPageSize();}else if(e.target.matches('.page-form')){e.preventDefault();changePage(Number(new FormData(e.target).get('page')));}else if(e.target.matches('.jump-form,.jump-mobile')){e.preventDefault();jump(new FormData(e.target).get('floor'));}else if(e.target.id==='new-category-form'){e.preventDefault();await mutateCategory({action:'create_category',board:$('#category-dialog').dataset.board,name:new FormData(e.target).get('name')},selectedCategories());}});
  document.addEventListener('input',e=>{if(e.target.id==='article-search'){state.globalQuery=e.target.value;if(state.article||document.body.classList.contains('in-essence'))openLibrary();else renderCatalogue();}if(e.target.id==='comment-search'){state.query=e.target.value;state.page=1;renderComments();}});
  document.addEventListener('change',e=>{const el=e.target; if(el.id==='article-sort'){el.closest('label').title='文章排序：'+el.selectedOptions[0].textContent;state.articleSort=el.value;if(!state.article&&!document.body.classList.contains('in-essence'))renderCatalogue();else renderLibrary();}else if(el.id==='comments-per-page'){applyPageSize();}else if(el.id==='comment-sort'){state.sort=el.value;state.page=1;renderComments();}else if(el.id==='analysis-category'){state.categoryFilter=el.value;state.page=1;renderComments();}else if(el.id==='only-op'){state.op=el.checked;state.page=1;renderComments();}else if(el.id==='only-substantive'){state.substantive=el.checked;state.page=1;renderComments();}});
  $('#about-dialog').addEventListener('click',e=>{if(e.target===$('#about-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
  window.addEventListener('hashchange',route);route();
  let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(measureText,100);});
})();
