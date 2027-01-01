// Сборка сайта для Vercel → dist/
//
// Исходник один: "ChikChirik Site -standalone src-.dc.html" (русский). Из него собираются
// страницы на трёх языках (ru: /, kk: /kz/, en: /en/), и для каждого языка:
//   главная, юридические документы (/terms, /privacy, /consent, /offer)
//   и страницы категорий (/videographers, /video-editors, /smm — список берётся из CATS в исходнике).
//
// 1. Копирует файлы сайта в dist/.
// 2. Перевод: словари i18n/<код>.json (строки), i18n/<код>-cats.json (категории),
//    i18n/<код>-docs.json (документы; если файла нет — тексты документов остаются на русском).
// 3. Для каждой страницы: SEO-теги из <helmet> переносятся в <head>, подставляются свои title,
//    description, canonical, hreflang и JSON-LD (тексты для документов — i18n/meta.json).
// 4. Пре-рендер: страницы открываются в headless Chrome, в HTML кладётся статическая копия текста
//    (#ssr) — её видят только боты без JS. Если Chrome недоступен, сборка не падает.
// 5. sitemap.xml генерируется из списка страниц.
//
// Новая категория/документ → добавьте id в rewrites в vercel.json (сборка предупредит).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'ChikChirik Site -standalone src-.dc.html');
const DIST = path.join(ROOT, 'dist');
const SITE = 'https://chikchirik.kz';
const TODAY = new Date().toISOString().slice(0, 10);
// Яндекс Метрика (счётчик на всех страницах; при пре-рендере запросы к ней блокируются)
const METRIKA_ID = 113654864;
// Google Ads: тег и конверсия «Клик в App Store / Google Play (сайт)» (категория «Исходящий клик»)
const GADS_ID = 'AW-18442700792';
const GADS_STORE_CLICK = 'AW-18442700792/npeOCNn-vbYdEPiPldpE';
// Google Ads: конверсия «Переход в Telegram-бота (сайт)» (категория «Регистрация», главное действие)
const GADS_TG_CLICK = 'AW-18442700792/cBakCIyw58MdEPiPldpE';
const ROOT_FILES = ['robots.txt', 'llms.txt', 'favicon.ico', 'favicon.png', 'apple-touch-icon.png', 'og.jpg'];

const LANGS = [
  { code: 'ru', dir: '', ogLocale: 'ru_RU' },
  { code: 'kk', dir: 'kz', ogLocale: 'kk_KZ', dict: 'kk.json', docs: 'kk-docs.json', cats: 'kk-cats.json', posts: 'kk-posts.json' },
  { code: 'en', dir: 'en', ogLocale: 'en_US', dict: 'en.json', cats: 'en-cats.json', posts: 'en-posts.json' },
];

// --- 1. Файлы ---
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(path.join(ROOT, 'assets'), path.join(DIST, 'assets'), {
  recursive: true,
  filter: (p) => !/\.png$/.test(p) || !fs.existsSync(p.replace(/\.png$/, '.webp')), // PNG с WebP-заменой не нужны
});
fs.cpSync(path.join(ROOT, '_ds'), path.join(DIST, '_ds'), { recursive: true });

// Скорость: библиотеки с собственного домена (те же файлы, что раньше грузились с unpkg/cdnjs —
// поэтому SRI-хеши в support.js продолжают совпадать), один CSS вместо девяти, шрифты одной ссылкой.
const VENDOR = {
  'react-18.3.1.min.js': 'node_modules/react/umd/react.production.min.js',
  'react-dom-18.3.1.min.js': 'node_modules/react-dom/umd/react-dom.production.min.js',
  'gsap-3.12.5.min.js': 'node_modules/gsap/dist/gsap.min.js',
  'scrolltrigger-3.12.5.min.js': 'node_modules/gsap/dist/ScrollTrigger.min.js',
  'lenis-1.1.13.min.js': 'node_modules/lenis/dist/lenis.min.js',
};
fs.mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
for (const [name, from] of Object.entries(VENDOR)) fs.copyFileSync(path.join(ROOT, from), path.join(DIST, 'vendor', name));
fs.writeFileSync(path.join(DIST, 'support.js'), fs.readFileSync(path.join(ROOT, 'support.js'), 'utf8')
  .replace('https://unpkg.com/react@18.3.1/umd/react.production.min.js', '/vendor/react-18.3.1.min.js')
  .replace('https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js', '/vendor/react-dom-18.3.1.min.js'));
const DS = fs.readdirSync(path.join(ROOT, '_ds'))[0];
const siteCss = ['fonts', 'colors', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'base']
  .map((t) => fs.readFileSync(path.join(ROOT, '_ds', DS, 'tokens', `${t}.css`), 'utf8').replace(/@import url\([^)]*\);?/g, ''))
  .join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n+/g, '\n');
// Шрифты Bitter и Golos Text (OFL) — со своего домена, @font-face из assets/fonts/fonts.css
const fontsCss = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', 'fonts.css'), 'utf8');
fs.writeFileSync(path.join(DIST, 'assets', 'site.css'), fontsCss + siteCss);
// файлы подтверждения прав (Google Search Console, Яндекс Вебмастер) и ключ IndexNow (<32 hex>.txt)
ROOT_FILES.push(...fs.readdirSync(path.join(ROOT, 'deploy-root')).filter((f) => /^(google[0-9a-f]+|yandex_[0-9a-f]+)\.html$|^[0-9a-f]{32}\.txt$/.test(f)));
for (const f of ROOT_FILES) {
  const p = path.join(ROOT, 'deploy-root', f);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(DIST, f));
}
// /go — посадочная для рекламы: «Открыть в Telegram» / «Скачать приложение» (noindex, не в sitemap)
fs.mkdirSync(path.join(DIST, 'go'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'deploy-root', 'go.html'), path.join(DIST, 'go', 'index.html'));
// /photo — посадочная для Google Ads «Фотографы»: одна кнопка «Оставить заявку» → бот (noindex, не в sitemap)
fs.mkdirSync(path.join(DIST, 'photo'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'deploy-root', 'photo.html'), path.join(DIST, 'photo', 'index.html'));

// --- Исходник и данные ---
const src = fs.readFileSync(SRC, 'utf8');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', f), 'utf8'));
const block = (html, start, end) => {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a) + end.length;
  if (a < 0 || b < end.length) throw new Error(`В исходнике не найден блок ${start}`);
  return [a, b];
};
const DOCS_START = 'const DOCS = [', DOCS_END = '\n];';
const CATS_START = '/*CATS*/', CATS_END = '/*END CATS*/';
const CITIES_START = '/*CITIES*/', CITIES_END = '/*END CITIES*/';
const POSTS_START = '/*POSTS*/', POSTS_END = '/*END POSTS*/';
const ruDocs = (() => { const [a, b] = block(src, DOCS_START, DOCS_END); return Function(`return ${src.slice(a + DOCS_START.length - 1, b - 1)}`)(); })();
const ruCats = (() => { const [a, b] = block(src, CATS_START, CATS_END); return JSON.parse(src.slice(a + CATS_START.length, b - CATS_END.length)); })();
const ruCities = (() => { const [a, b] = block(src, CITIES_START, CITIES_END); return JSON.parse(src.slice(a + CITIES_START.length, b - CITIES_END.length)); })();
const ruPosts = (() => { const [a, b] = block(src, POSTS_START, POSTS_END); return JSON.parse(src.slice(a + POSTS_START.length, b - POSTS_END.length)); })();
const meta = readJson('meta.json');

const ROUTES = [
  { id: '', type: 'home' },
  ...ruDocs.map((d) => ({ id: d.id, type: 'doc' })),
  ...ruCats.cats.map((c) => ({ id: c.id, type: 'cat' })),
  ...ruCities.pages.map((c) => ({ id: c.id, type: 'city' })), // городские страницы — только на русском
  { id: 'blog', type: 'blog' },
  ...ruPosts.posts.map((p) => ({ id: `blog/${p.slug}`, type: 'post', slug: p.slug })),
];
const urlOf = (lang, id) => `/${lang.dir ? lang.dir + '/' : ''}${id}`;
const exists = (lang, route) => route.type !== 'city' || lang.code === 'ru';
// Документы на английском не переведены (текст на русском) — такие страницы не индексируем
const indexable = (lang, route) => !(route.type === 'doc' && lang.code === 'en') && exists(lang, route);

// --- 2. Перевод ---
function translate(html, lang) {
  if (!lang.dict) return html;
  const dict = readJson(lang.dict).strings;
  const pairs = Object.entries(dict).sort((x, y) => y[0].length - x[0].length);
  const apply = (text, only) => {
    for (const [from, to] of pairs) if (!only || only(from)) text = text.split(from).join(to);
    return text;
  };
  // Категории — целиком из i18n/<код>-cats.json
  const cats = readJson(lang.cats);
  delete cats._comment;
  let [a, b] = block(html, CATS_START, CATS_END);
  html = html.slice(0, a) + CATS_START + JSON.stringify(cats) + CATS_END + html.slice(b);
  // Городские страницы есть только на русском
  [a, b] = block(html, CITIES_START, CITIES_END);
  html = html.slice(0, a) + CITIES_START + '{"ui":{},"pages":[]}' + CITIES_END + html.slice(b);
  // Блог — целиком из i18n/<код>-posts.json
  const posts = readJson(lang.posts);
  delete posts._comment;
  [a, b] = block(html, POSTS_START, POSTS_END);
  html = html.slice(0, a) + POSTS_START + JSON.stringify(posts) + POSTS_END + html.slice(b);
  // Документы — переведённые целиком, если есть файл, иначе только названия
  const docs = lang.docs ? readJson(lang.docs).docs : null;
  [a, b] = block(html, DOCS_START, DOCS_END);
  if (docs) html = html.slice(0, a) + `const DOCS = ${JSON.stringify(docs)};` + html.slice(b);
  [a, b] = block(html, DOCS_START, docs ? '];' : DOCS_END);
  const [c, d] = block(html, CATS_START, CATS_END);
  const [e, f] = block(html, POSTS_START, POSTS_END);
  // Словарь применяется ко всему, кроме данных документов, категорий и блога (CATS идут раньше POSTS)
  return apply(html.slice(0, a))
    + (docs ? html.slice(a, b) : apply(html.slice(a, b), (s) => s.startsWith('title: ')))
    + apply(html.slice(b, c)) + html.slice(c, d) + apply(html.slice(d, e)) + html.slice(e, f) + apply(html.slice(f));
}

// Пути к файлам — абсолютные (страницы лежат во вложенных папках)
const absolutize = (html) => html.replace(/(["'(]|, )(?:\.\/)?(assets|_ds|support\.js)(?=[\/"'])/g, '$1/$2');

function leftoverRussian(html) {
  const [a, b] = block(html, DOCS_START, '];');
  const rest = (html.slice(0, a) + html.slice(b))
    .replace(/data-props="[^"]*"/, '')
    .replace(/Русский|Қазақша/g, '')
    .replace(/"headline": "[^"]*"(?=, "datePublished": "[^"]*", "inLanguage": "kk")/g, '') // казахские заголовки СМИ не переводим
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1'); // комментарии в коде
  return [...new Set((rest.match(/[А-Яа-яЁё][А-Яа-яЁё\s,.«»—-]*/g) || []).map((t) => t.trim()).filter(Boolean))];
}

// Скорость: в каждой странице оставляем только её данные. Тексты документов нужны только на странице
// документа, подробности категорий — только на странице категории; остальным хватает названий (подвал).
function trimData(html, route) {
  let [a, b] = block(html, DOCS_START, '];');
  const docs = Function(`return ${html.slice(a + DOCS_START.length - 1, b - 1)}`)();
  const slimDocs = docs.map((d) => (route.type === 'doc' && d.id === route.id ? d : { id: d.id, title: d.title, sections: [] }));
  html = html.slice(0, a) + `const DOCS = ${JSON.stringify(slimDocs)};` + html.slice(b);
  if (route.type !== 'cat') {
    [a, b] = block(html, CATS_START, CATS_END);
    const cats = JSON.parse(html.slice(a + CATS_START.length, b - CATS_END.length));
    cats.cats = cats.cats.map((c) => ({ id: c.id, name: c.name, img: c.img, tips: [], faq: [], related: [] }));
    html = html.slice(0, a) + CATS_START + JSON.stringify(cats) + CATS_END + html.slice(b);
  }
  // Карточки исполнителей (pros) нужны только на странице своей профессии
  if (route.type === 'cat') {
    [a, b] = block(html, CATS_START, CATS_END);
    const cats = JSON.parse(html.slice(a + CATS_START.length, b - CATS_END.length));
    for (const c of cats.cats) if (c.id !== route.id) delete c.pros;
    html = html.slice(0, a) + CATS_START + JSON.stringify(cats) + CATS_END + html.slice(b);
  }
  // Города: на городской странице — её данные, на странице профессии — только ссылки, на остальных ничего
  [a, b] = block(html, CITIES_START, CITIES_END);
  const cities = JSON.parse(html.slice(a + CITIES_START.length, b - CITIES_END.length));
  cities.pages = route.type === 'city' ? cities.pages.filter((c) => c.id === route.id)
    : route.type === 'cat' ? cities.pages.filter((c) => c.cat === route.id).map((c) => ({ id: c.id, cat: c.cat, h1: c.h1 })) : [];
  html = html.slice(0, a) + CITIES_START + JSON.stringify(cities) + CITIES_END + html.slice(b);
  [a, b] = block(html, POSTS_START, POSTS_END);
  const posts = JSON.parse(html.slice(a + POSTS_START.length, b - POSTS_END.length));
  posts.posts = posts.posts.map((p) => (route.type === 'post' && p.slug === route.slug ? p : { ...p, sections: [], faq: [] }));
  html = html.slice(0, a) + POSTS_START + JSON.stringify(posts) + POSTS_END + html.slice(b);
  return html;
}

// Шаблон <x-dc> скрыт CSS, но боты без JS (GPTBot, PerplexityBot, OAI-SearchBot) читают его как текст:
// на каждой странице оказывались текст главной, второй H1 и заготовки {{…}}. Прячем шаблон в
// <script type="text/x-dc-template"> (его текст ботами не индексируется) и до запуска рантайма
// (он стартует на DOMContentLoaded) возвращаем разметку в пустой <x-dc>.
function hideTemplate(html) {
  const open = '<x-dc>', close = '</x-dc>';
  const a = html.indexOf(open), b = html.lastIndexOf(close);
  if (a === -1 || b < a) return html;
  const tpl = html.slice(a + open.length, b).replace(/<\/script/gi, '<\\/script');
  // Googlebot читает текст <script> и принимал href="{{ homeUrl }}" за ссылки (404 в Search Console),
  // поэтому атрибуты с заготовками прячем под data-tpl-*, а шаблон разбираем в отдельном документе:
  // в DOM страницы такие ссылки не попадают. Рантайм читает шаблон через x-dc.innerHTML.
  const hidden = tpl.replace(/(\s)(href|src)="([^"]*\{\{)/g, '$1data-tpl-$2="$3');
  const restore = '<script>(function(){var t=document.getElementById("dc-tpl"),d=document.querySelector("x-dc");'
    + 'if(!t||!d)return;var h=t.textContent.replace(/<\\\\\\/script/gi,"<\\/script").replace(/(\\s)data-tpl-(href|src)="/g,\'$1$2="\');'
    + 'var x=document.implementation.createHTMLDocument("").createElement("x-dc");x.innerHTML=h;'
    + 'Object.defineProperty(d,"innerHTML",{get:function(){return x.innerHTML}})})()</script>';
  return html.slice(0, a) + `${open}${close}\n<script type="text/x-dc-template" id="dc-tpl">${hidden}</script>\n${restore}` + html.slice(b + close.length);
}

// --- 3. <head> для конкретной страницы ---
const esc =(s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function hoistHead(html) {
  const hm = /<helmet>([\s\S]*?)<\/helmet>/.exec(html);
  if (!hm) throw new Error('В исходнике не найден <helmet>');
  const seoTag = /<title>[\s\S]*?<\/title>|<meta\b(?=[^>]*\b(?:name|property)=)[^>]*>|<link\b(?=[^>]*\brel="(?:canonical|icon|apple-touch-icon)")[^>]*>|<script type="application\/ld\+json">[\s\S]*?<\/script>/g;
  const hoisted = hm[1].match(seoTag) || [];
  // Из <helmet> (его подключает скрипт после старта) убираем стили дизайн-системы, неиспользуемый
  // _ds_bundle.js и библиотеки анимации — они подключаются ниже прямо в <head>
  const inlineStyles = hm[1].match(/<style>[\s\S]*?<\/style>/g) || [];
  const rest = hm[1].replace(seoTag, '')
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<link rel="stylesheet" href="[^"]*_ds\/[^"]*">/g, '')
    .replace(/<script src="[^"]*(?:_ds_bundle\.js|gsap\.min\.js|ScrollTrigger\.min\.js|lenis\.min\.js)"><\/script>/g, '')
    .replace(/\n\s*\n+/g, '\n');
  html = html.replace(hm[0], `<helmet>${rest}</helmet>`);
  const headExtra = [
    ...hoisted,
    '<!--hreflang-->',
    '<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/golos-text-400-cyrillic.woff2" crossorigin>',
    '<link rel="preload" as="font" type="font/woff2" href="/assets/fonts/golos-text-800-cyrillic.woff2" crossorigin>',
    '<link rel="preload" as="script" href="/vendor/react-18.3.1.min.js" crossorigin="anonymous" integrity="sha384-DGyLxAyjq0f9SPpVevD6IgztCFlnMF6oW/XQGmfe+IsZ8TqEiDrcHkMLKI6fiB/Z">',
    '<link rel="preload" as="script" href="/vendor/react-dom-18.3.1.min.js" crossorigin="anonymous" integrity="sha384-gTGxhz21lVGYNMcdJOyq01Edg0jhn/c22nsx0kyqP0TxaV5WVdsSH1fSDUf5YJj1">',
    '<link rel="stylesheet" href="/assets/site.css">',
    ...inlineStyles,
    '<link rel="preload" as="script" href="/vendor/gsap-3.12.5.min.js">',
    '<link rel="preload" as="script" href="/vendor/scrolltrigger-3.12.5.min.js">',
    '<link rel="preload" as="script" href="/vendor/lenis-1.1.13.min.js">',
    '<script async src="/vendor/gsap-3.12.5.min.js"></script>',
    '<script async src="/vendor/scrolltrigger-3.12.5.min.js"></script>',
    '<script async src="/vendor/lenis-1.1.13.min.js"></script>',
    '<script>document.documentElement.className+=" js"</script>',
    // Метрика и тег Google Ads грузятся после загрузки страницы (не мешают первой отрисовке);
    // события до загрузки копятся в очередях ym.a / dataLayer и отправляются позже.
    // Клик по ссылке на App Store / Google Play = цель Метрики store_click + конверсия Google Ads.
    `<script>window.ym=window.ym||function(){(ym.a=ym.a||[]).push(arguments)};ym.l=1*new Date();ym(${METRIKA_ID},'init',{ssr:true,clickmap:true,trackLinks:true,accurateTrackBounce:true});window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config','${GADS_ID}');try{if(/[?&](gclid|gbraid|wbraid)=|utm_source=google/.test(location.search))sessionStorage.setItem('cc_gads','1')}catch(e){}document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;if(/t\\.me\\/Chikchirik_bird_bot/i.test(a.href)){var gads=false;try{gads=sessionStorage.getItem('cc_gads')==='1'}catch(x){}if(gads)a.href=a.href.replace('ref_site_','ref_gads_');var rf=(/startapp=([A-Za-z0-9_]+)/.exec(a.href)||[])[1]||'';ym(${METRIKA_ID},'reachGoal','go_tg_click',{ref:rf,page:location.pathname,block:a.getAttribute('data-tg')||'other'});try{gtag('event','conversion',{send_to:'${GADS_TG_CLICK}'})}catch(x){}return}var m=/apps\\.apple\\.com|play\\.google\\.com/.exec(a.href);if(!m)return;var st=m[0].indexOf('apple')>-1?'app_store':'google_play';ym(${METRIKA_ID},'reachGoal','store_click',{store:st,page:location.pathname});gtag('event','conversion',{send_to:'${GADS_STORE_CLICK}'})},true);setInterval(function(){var st=document.querySelector('.cat-sticky'),h=document.querySelector('[data-tg="hero"]');if(!st||!h)return;var r=h.getBoundingClientRect();st.classList.toggle('on',r.bottom<0)},300);addEventListener('load',function(){setTimeout(function(){var s=document.createElement('script');s.async=1;s.src='https://mc.yandex.ru/metrika/tag.js?id=${METRIKA_ID}';document.head.appendChild(s);var g=document.createElement('script');g.async=1;g.src='https://www.googletagmanager.com/gtag/js?id=${GADS_ID}';document.head.appendChild(g)},1500)});</script>`,
    '<style>x-dc{display:none}.js #ssr{display:none}#ssr{font-family:system-ui,sans-serif;max-width:960px;margin:0 auto;padding:24px 16px;line-height:1.5}#ssr img{max-width:240px;height:auto}</style>',
  ].join('\n');
  html = html.replace(/<body>/, `<body>\n<noscript><div><img src="https://mc.yandex.ru/watch/${METRIKA_ID}" style="position:absolute;left:-9999px" alt=""></div></noscript>`);
  return html.replace(/(<meta name="viewport"[^>]*>)/, `$1\n${headExtra}`);
}

function pageHead(html, lang, route, data) {
  const url = SITE + urlOf(lang, route.id);
  const alternates = [
    ...(indexable(lang, route) ? [] : ['<meta name="robots" content="noindex, follow">']),
    ...LANGS.filter((l) => indexable(l, route)).map((l) => `<link rel="alternate" hreflang="${l.code}" href="${SITE}${urlOf(l, route.id)}">`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}${urlOf(LANGS[0], route.id)}">`,
  ].join('\n');
  html = html.replace('<!--hreflang-->', alternates)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`);
  // Главная берёт разметку из исходника как есть — обновляем только дату изменения WebPage
  if (route.type === 'home') return html.replace(/("@type": "WebPage"[^\]]*?"dateModified": ")\d{4}-\d{2}-\d{2}(")/, `$1${TODAY}$2`);

  const { title, desc, name, faq } = data;
  // Своё превью для страниц категорий (assets/og/<язык>-<id>.jpg)
  const ogName = `${lang.code}-${route.id.replace('/', '-')}.jpg`;
  if (['cat', 'city', 'post'].includes(route.type) && fs.existsSync(path.join(ROOT, 'assets', 'og', ogName))) {
    const og = `${SITE}/assets/og/${ogName}`;
    html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${og}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${og}">`);
  }
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`);
  // JSON-LD: своя WebPage, хлебные крошки, FAQ категории (у документов FAQ главной убираем)
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (m, open, json, close) => {
    const ld = JSON.parse(json);
    const home = SITE + urlOf(lang, '');
    ld['@graph'] = ld['@graph'].flatMap((n) => {
      // dateModified = дата сборки, как <lastmod> в sitemap: дата в исходнике устаревала и тянулась на все страницы
      if (n['@type'] === 'WebPage') return [{ ...n, '@id': url + '#webpage', url, name: title, description: desc, breadcrumb: { '@id': url + '#breadcrumb' }, dateModified: TODAY }];
      if (n['@type'] === 'FAQPage') return faq && faq.length ? [{ '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }] : [];
      return [n];
    });
    const crumbs = [{ name: data.homeName, item: home }, ...(data.parent ? [data.parent] : []), { name, item: url }];
    ld['@graph'].push({
      '@type': 'BreadcrumbList', '@id': url + '#breadcrumb',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })),
    });
    if (data.article) ld['@graph'].push({ '@type': 'BlogPosting', '@id': url + '#article', mainEntityOfPage: { '@id': url + '#webpage' }, headline: data.article.title, description: desc, image: data.article.image, datePublished: data.article.date, dateModified: data.article.updated || data.article.date, inLanguage: lang.code, author: { '@type': 'Person', name: 'Chingiz Kazykhanov', jobTitle: 'Founder', worksFor: { '@id': 'https://chikchirik.kz/#org' } }, publisher: { '@id': 'https://chikchirik.kz/#org' } });
    return open + JSON.stringify(ld) + close;
  });
}

// --- Сборка страниц ---
const PAGES = [];
for (const lang of LANGS) {
  if (lang.dict) {
    const missing = Object.keys(readJson('en.json').strings).filter((k) => !(k in readJson(lang.dict).strings));
    if (missing.length) console.warn(`⚠️  В i18n/${lang.dict} нет переводов для:\n  ${missing.join('\n  ')}`);
  }
  const html = hoistHead(absolutize(translate(src, lang)));
  if (lang.code === 'en') {
    const left = leftoverRussian(html);
    if (left.length) console.warn(`⚠️  На английской странице остался русский текст (добавьте в i18n/en.json и i18n/kk.json):\n  ${left.join('\n  ')}`);
  }
  const cats = lang.cats ? readJson(lang.cats) : ruCats;
  const posts = lang.posts ? readJson(lang.posts) : ruPosts;
  const blogUrl = SITE + urlOf(lang, 'blog');
  for (const route of ROUTES.filter((r) => exists(lang, r))) {
    let data = {};
    if (route.type === 'doc') {
      const m = meta[lang.code][route.id];
      data = { title: m.title, desc: m.desc, name: m.title.replace(/ — ChikChirik$/, ''), homeName: cats.ui.home };
    } else if (route.type === 'cat') {
      const c = cats.cats.find((x) => x.id === route.id);
      data = { title: c.metaTitle, desc: c.metaDesc, name: c.name, faq: c.faq, homeName: cats.ui.home };
      if (c.metaTitle.length > 65 || c.metaDesc.length > 165) console.warn(`⚠️  Длинные title/description: ${lang.code}/${route.id} (${c.metaTitle.length}/${c.metaDesc.length})`);
    } else if (route.type === 'city') {
      const c = ruCities.pages.find((x) => x.id === route.id);
      const parent = cats.cats.find((x) => x.id === c.cat);
      data = { title: c.metaTitle, desc: c.metaDesc, name: c.name, faq: c.faq, homeName: cats.ui.home, parent: { name: parent.name, item: SITE + urlOf(lang, parent.id) } };
      if (c.metaTitle.length > 65 || c.metaDesc.length > 165) console.warn(`⚠️  Длинные title/description: ${route.id} (${c.metaTitle.length}/${c.metaDesc.length})`);
    } else if (route.type === 'blog') {
      data = { title: posts.ui.blogMetaTitle, desc: posts.ui.blogMetaDesc, name: posts.ui.blog, homeName: posts.ui.home };
    } else if (route.type === 'post') {
      const p = posts.posts.find((x) => x.slug === route.slug);
      const ogName = `${lang.code}-blog-${p.slug}.jpg`;
      data = { title: p.metaTitle, desc: p.metaDesc, name: p.title, faq: p.faq, homeName: posts.ui.home, parent: { name: posts.ui.blog, item: blogUrl },
        article: { title: p.title, date: p.date, updated: p.updated, image: fs.existsSync(path.join(ROOT, 'assets', 'og', ogName)) ? `${SITE}/assets/og/${ogName}` : `${SITE}/og.jpg` } };
      if (p.metaTitle.length > 65 || p.metaDesc.length > 165) console.warn(`⚠️  Длинные title/description: ${lang.code}/${route.id} (${p.metaTitle.length}/${p.metaDesc.length})`);
    }
    const url = urlOf(lang, route.id);
    PAGES.push({ url, file: path.join(lang.dir, route.id, 'index.html'), html: hideTemplate(pageHead(trimData(html, route), lang, route, data)) });
  }
}
for (const pg of PAGES) {
  fs.mkdirSync(path.dirname(path.join(DIST, pg.file)), { recursive: true });
  fs.writeFileSync(path.join(DIST, pg.file), pg.html);
}
console.log(`Страниц: ${PAGES.length}`);

// Проверка: все адреса документов и категорий есть в rewrites vercel.json
const vercel = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
const notRouted = ROUTES.filter((r) => r.id && !r.id.startsWith('blog') && !r.id.split('/').every((part) => vercel.includes(part))).map((r) => r.id);
if (!vercel.includes('/blog/:slug')) notRouted.push('blog');
if (notRouted.length) console.warn(`⚠️  Добавьте в rewrites vercel.json: ${notRouted.join(', ')}`);

// --- 404 ---
{
  const ru = ruCats;
  const links = ru.cats.map((c) => `<a href="/${c.id}">${c.name}</a>`).join('');
  fs.writeFileSync(path.join(DIST, '404.html'), `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Страница не найдена — ChikChirik</title><meta name="robots" content="noindex">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="stylesheet" href="/assets/site.css">
<style>body{font-family:var(--font-text);color:var(--ink-1000);background:#fff;margin:0}main{max-width:760px;margin:0 auto;padding:72px 16px;display:flex;flex-direction:column;gap:24px}
h1{margin:0;font-size:clamp(40px,7vw,72px);line-height:1;letter-spacing:-.04em;font-weight:800}p{margin:0;font-size:18px;line-height:1.5;color:var(--ink-600)}
.btn{align-self:flex-start;height:52px;padding:0 24px;display:flex;align-items:center;border-radius:999px;background:var(--blue-500);color:#fff;font-weight:600}
.cats{display:flex;flex-wrap:wrap;gap:8px}.cats a{padding:10px 14px;border-radius:999px;background:var(--ink-50);color:var(--ink-800);font-size:15px;font-weight:500}
.alt{font-size:15px;color:var(--ink-600)}.alt a{color:var(--blue-600)}a{text-decoration:none}</style></head>
<body><main><a href="/"><img src="/assets/logo-wordmark.png" alt="ChikChirik" style="height:28px"></a>
<h1>Страница не найдена</h1><p>Такой страницы нет — возможно, ссылка устарела. Начни с главной или выбери специалистов:</p>
<a class="btn" href="/">На главную</a><div class="cats">${links}</div>
<p class="alt">Бет табылмады — <a href="/kz/">басты бетке</a> · Page not found — <a href="/en/">home</a></p></main></body></html>
`);
}

// --- 5. sitemap.xml ---
const sitemap = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
for (const route of ROUTES) {
  const alts = [
    ...LANGS.filter((l) => indexable(l, route)).map((l) => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${SITE}${urlOf(l, route.id)}"/>`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${urlOf(LANGS[0], route.id)}"/>`,
  ];
  for (const lang of LANGS.filter((l) => indexable(l, route))) sitemap.push('  <url>', `    <loc>${SITE}${urlOf(lang, route.id)}</loc>`, `    <lastmod>${TODAY}</lastmod>`, ...alts, '  </url>');
}
sitemap.push('</urlset>', '');
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap.join('\n'));

// --- 4. Пре-рендер ---
async function launch() {
  const puppeteer = (await import('puppeteer-core')).default;
  if (process.platform === 'linux') {
    const chromium = (await import('@sparticuz/chromium')).default;
    return puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  }
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return puppeteer.launch({ executablePath: process.env.CHROME_PATH || mac, headless: true });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let file = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!file.startsWith(DIST) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function prerender(browser, port, url) {
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1280, height: 900 });
    // Не засчитывать визиты сборки в Метрику и Google Ads
    await page.setRequestInterception(true);
    page.on('request', (req) => (/mc\.yandex\.(ru|com|kz)|googletagmanager\.com|google-analytics\.com|googleadservices\.com|doubleclick\.net/.test(req.url()) ? req.abort() : req.continue()));
    await page.goto(`http://127.0.0.1:${port}${url}`, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.waitForSelector('#dc-root h1', { timeout: 30000 });
    // «Чистая» семантическая копия: без стилей, скриптов, декоративных элементов и id (чтобы якоря вели на живую страницу)
    return await page.evaluate(() => {
      const root = document.querySelector('#dc-root').cloneNode(true);
      // Заголовки, анимированные по словам, хранят текст в aria-label, а слова — в aria-hidden
      root.querySelectorAll('[aria-label]').forEach((el) => {
        if (/^H[1-6]$/.test(el.tagName) || el.querySelector('[aria-hidden="true"]')) el.textContent = el.getAttribute('aria-label');
      });
      root.querySelectorAll('script,style,svg,canvas,video,iframe,noscript,[aria-hidden="true"]').forEach((n) => n.remove());
      root.querySelectorAll('*').forEach((el) => {
        for (const a of [...el.attributes]) if (!['href', 'src', 'alt'].includes(a.name)) el.removeAttribute(a.name);
      });
      return root.innerHTML.replace(/<(div|span)>\s*<\/\1>/g, '').replace(/\s{2,}/g, ' ');
    });
  } finally {
    await page.close();
  }
}

const srv = await serve();
let browser;
try {
  browser = await launch();
  const queue = [...PAGES];
  let done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let pg; (pg = queue.shift());) {
      const ssr = await prerender(browser, srv.address().port, pg.url);
      fs.writeFileSync(path.join(DIST, pg.file), pg.html.replace(/<body>\n/, `<body>\n<div id="ssr">${ssr}</div>\n`));
      done++;
    }
  }));
  console.log(`Пре-рендер: ${done} из ${PAGES.length} страниц`);
} catch (e) {
  console.warn('⚠️  Пре-рендер пропущен:', e.message);
} finally {
  if (browser) await browser.close();
  srv.close();
}
