// Export only reader-published content, analyses and displayed media. No hosting identity is included.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [requestedOutput, ...extra] = process.argv.slice(2);
if (extra.length) throw new Error('Usage: node tools/prepare_reader_export.mjs [output_directory]');
const checkout = path.resolve(requestedOutput ?? path.join(root, 'public-reader-export'));
if (checkout === root || checkout.startsWith(path.join(root,'discussions')+path.sep)) throw new Error('Use a separate export directory');
mkdirSync(checkout, { recursive: true });

const catalogPath = 'web/data/catalog.js';
const context = { window: {} };
const read = file => readFileSync(path.join(root, file), 'utf8');
vm.runInNewContext(read(catalogPath), context);
const catalog = context.window.READER_CATALOG;
const pick = (value, keys) => Object.fromEntries(keys.split(' ').filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
const js = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
const escapeHTML = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const noIndex = '<meta name="robots" content="noindex">';
const mediaFiles = new Set();
const reports = new Set();
const files = new Map();

function publicMedia(media, postId) {
  return (media || []).map(item => {
    if (typeof item === 'string') return item;
    const asset = pick(item, 'kind status description url local_path');
    if (asset.local_path) {
      const parts = asset.local_path.split('/');
      if (parts[0] !== 'discussions' || parts[1] !== postId || !parts.includes('media') ||
          parts.includes('..') || !/\.(?:avif|gif|ico|jpe?g|png|webp)$/i.test(asset.local_path)) {
        throw new Error(`Unexpected reader media: ${asset.local_path}`);
      }
      mediaFiles.add(asset.local_path);
    }
    return asset;
  });
}

function publicText(record, postId) {
  const result = pick(record, 'text date_display date_iso hashtags views_display likes edited author_label floor parent status source_url url is_op reply_references media_notes');
  if (record.status && record.status !== 'readable') {
    result.text = '';
    return result;
  }
  result.author = record.author ? pick(record.author, 'label handle') : null;
  result.links = (record.links || []).map(link => pick(link, 'url text label'));
  result.media = publicMedia(record.media, postId);
  const history = record.edit_history;
  const versions = Array.isArray(history) ? history : history?.versions;
  if (versions?.length) {
    result.edit_history = {
      observed_at: history.observed_at,
      versions: versions.map(version => ({ ...pick(version, 'text date_display date_iso'), media: publicMedia(version.media, postId) })),
    };
  }
  return result;
}

context.window.DiscussionData = { register(article) {
  const id = article.post_id;
  const artifacts = article.artifacts.filter(asset => asset.role === 'report').map(asset => {
    if (asset.path !== 'outputs/Dcard_留言與論點分析.html' &&
        !(asset.path.startsWith(`discussions/${id}/`) && /\/(?:analysis|exports)\/[^/]+\.html$/.test(asset.path))) {
      throw new Error(`Unexpected reader report: ${asset.path}`);
    }
    reports.add(asset.path);
    return pick(asset, 'role path analysis_date verification_scope');
  });
  const data = {
    ...pick(article, 'post_id title source_url analysis_metadata'),
    post: publicText(article.post, id),
    comments: article.comments.map(comment => ({ ...publicText(comment, id), analysis: comment.analysis })),
    collection: pick(article.collection, 'collected_at collected_date timezone method coverage limitations complete'),
    supplement: pick(article.supplement, 'observed_at timezone coverage limitations'),
    artifacts,
    source_paths: [],
  };
  files.set(`web/data/${id}.js`, `window.DiscussionData.register(${js(data)});\n`);
} };

const index = read('index.html')
  .replace('私人的文章與討論閱讀庫', '文章與討論閱讀庫')
  .replace('</head>', `  ${noIndex}\n  <meta name="reader-public" content="true">\n</head>`)
  .replace(/^.*class="private-badge".*\n/m, '');
files.set('index.html', index);
catalog.articles.forEach(entry => { delete entry.summary; });
files.set(catalogPath, `window.READER_CATALOG=${js(catalog)};\n`);

function addPage(directory, route, title) {
  files.set(`${directory}/index.html`, index.replace(/<title>[^<]*<\/title>/,
    `<base href="/"><meta name="reader-route" content="${escapeHTML(route)}"><title>${escapeHTML(title)}｜爬聞 Crawwl</title>`));
}
for (const entry of catalog.articles) {
  if (!/^\d+$/.test(entry.post_id)) throw new Error('Invalid article ID');
  vm.runInNewContext(read(entry.data_path), context);
  addPage(`p/${entry.post_id}`, `#post=${entry.post_id}`, entry.title);
}
addPage('e', '#essence', '精華');
for (const topic of catalog.essence) {
  if (!/^[a-z0-9-]+$/.test(topic.id)) throw new Error('Invalid essence ID');
  addPage(`e/${topic.id}`, `#essence/${topic.id}`, topic.title);
}
for (const report of reports) {
  const contents = read(report)
    .replace(/<title(?:\s[^>]*)?>/i, `${noIndex}$&`)
    .replace(/可下載同目錄的 <a href="Dcard_完整留言與分析\.json">[^<]+<\/a> 或 <a href="Dcard_逐則整理\.csv">[^<]+<\/a>。/, '');
  files.set(report, contents);
}
files.set('docs/收集與上架流程.md', '# 爬聞 Crawwl\n\n閱讀庫保存已上架的文章、回覆、媒體與論點分析。\n\n在文章或精華標題旁選擇「分享」，即可複製可直接打開該頁的短網址。\n');

const staging = mkdtempSync(path.join(checkout, '.reader-'));
const destination = path.join(checkout, 'dist');
function output(file) {
  const target = path.join(staging, file);
  if (!target.startsWith(staging + path.sep)) throw new Error(`Invalid output path: ${file}`);
  mkdirSync(path.dirname(target), { recursive: true });
  return target;
}
try {
  for (const [file, content] of files) writeFileSync(output(file), content);
  for (const file of ['web/app.js', 'web/style.css', 'web/assets/crawwl-logo.svg', 'web/assets/crawwl-favicon.svg', 'web/assets/favicon-32.png', ...mediaFiles]) {
    const source = realpathSync(path.join(root, file));
    if (!source.startsWith(realpathSync(root) + path.sep)) throw new Error(`Invalid reader file: ${file}`);
    copyFileSync(source, output(file));
  }
  rmSync(destination, { recursive: true, force: true });
  renameSync(staging, destination);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
console.log(JSON.stringify({ articles: catalog.articles.length, essence: catalog.essence.length, reports: reports.size, media: mediaFiles.size, directory: destination }));
