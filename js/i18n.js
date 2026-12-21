// 表示言語のしくみ。文言そのものは lang/<言語>.js にあり、読み込むと I18N.add で登録される
// 言語は「保存した選択 → 端末の言語 → 英語」の順に決まり、トップ画面で切り替えられる
const I18N = (() => {
  // 対応する言語（並びは切り替えメニューの順）
  const LANGS = ['ja', 'en', 'es', 'pt-BR', 'de', 'fr', 'it', 'ko', 'zh-TW', 'id', 'ru', 'vi', 'tr', 'th', 'ar'];
  const packs = {}; // code → { meta, dict }
  const STORE_KEY = 'derby-jockey-lang';
  let lang = 'en';
  const listeners = [];

  function add(code, meta, dict) { packs[code] = { meta, dict }; }

  // 端末やブラウザの言語コード（例: pt-PT, zh-Hant-HK, in）を、対応する言語に当てはめる
  function match(tag) {
    if (!tag) return null;
    const t = String(tag).replace('_', '-').toLowerCase();
    const base = t.split('-')[0];
    if (base === 'zh') return 'zh-TW'; // 中国語は繁体字の 1 種類だけ
    if (base === 'pt') return 'pt-BR';
    if (base === 'in') return 'id'; // 古い Android はインドネシア語を in と返す
    return LANGS.find((l) => l.toLowerCase() === t || l.toLowerCase() === base) || null;
  }

  // 言語を決める（lang/*.js を読み込んだ後に一度だけ呼ぶ）
  function init() {
    const ok = (l) => l && packs[l];
    let picked = null;
    // web-only:start
    // Web 版だけ：URL の ?lang=xx で言語を指定できる（共有リンク・確認用）
    try { picked = match(new URLSearchParams(location.search).get('lang')); } catch (e) { /* 無視 */ }
    // web-only:end
    if (!ok(picked)) {
      let saved = null;
      try { saved = localStorage.getItem(STORE_KEY); } catch (e) { /* 保存不可 */ }
      picked = match(saved);
    }
    if (!ok(picked)) {
      const tags = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]);
      for (const tag of tags) { picked = match(tag); if (ok(picked)) break; }
    }
    lang = ok(picked) ? picked : 'en';
  }

  function raw(key) {
    for (const l of [lang, 'en', 'ja']) {
      const p = packs[l];
      if (p && p.dict[key] !== undefined) return p.dict[key];
    }
    return undefined;
  }

  // t('res.won', { race: '皐月賞' }) → '皐月賞制覇！'
  function t(key, vars) {
    const s = raw(key);
    if (s === undefined) return key;
    if (Array.isArray(s)) return s;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : s;
  }

  const meta = () => (packs[lang] || packs.en).meta;
  // 日付は数字を算用数字にそろえる（アラビア語でも 0〜9）
  function fmt(opts, m, d) {
    try {
      return new Intl.DateTimeFormat(meta().locale + '-u-nu-latn', Object.assign({ timeZone: 'UTC' }, opts))
        .format(new Date(Date.UTC(2025, m - 1, d || 1)));
    } catch (e) {
      return d ? `${m}/${d}` : String(m);
    }
  }
  // 月（ja: 5月 / en: May）
  function month(m) { return fmt({ month: 'short' }, m); }
  // 開催日（ja: 6月1日 / en: Jun 1）
  function date(m, d) { return fmt({ month: 'short', day: 'numeric' }, m, d); }
  // 順位（ja: 3 / en: 3rd）。「3着」「3番手」「3番人気」などの数字部分
  function ord(n) { return meta().ord(n); }

  // data-i18n（文字）/ data-i18n-html（タグを含む）/ data-i18n-href（リンク先）/ data-i18n-title（ツールチップ）の付いた要素を書き換える
  function apply() {
    document.documentElement.lang = lang;
    document.documentElement.dir = meta().dir || 'ltr';
    document.title = t('doc.title');
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-href]').forEach((el) => { el.href = t(el.dataset.i18nHref); });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
    const sel = document.getElementById('lang-select');
    if (sel) {
      if (!sel.options.length) {
        for (const l of LANGS) {
          if (!packs[l]) continue;
          const o = document.createElement('option');
          o.value = l;
          o.textContent = packs[l].meta.name;
          sel.appendChild(o);
        }
      }
      sel.value = lang;
    }
  }

  function setLang(l) {
    if (!packs[l] || l === lang) return;
    lang = l;
    try { localStorage.setItem(STORE_KEY, l); } catch (e) { /* 保存不可 */ }
    apply();
    listeners.forEach((f) => f(l));
  }

  return {
    LANGS, add, init, t, month, date, ord, apply, setLang,
    get lang() { return lang; },
    get dir() { return meta().dir || 'ltr'; },
    onChange(f) { listeners.push(f); },
  };
})();
