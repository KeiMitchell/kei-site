/*
 * Prerender the Japanese pages.
 *
 * The site ships English HTML and swaps in Japanese at runtime from a `T`
 * dictionary keyed by data-i18n. That works for visitors but not for crawlers:
 * GPTBot, ClaudeBot and friends do not run the script, so every /ja/ URL used
 * to serve English text. This applies T.ja at build time and writes real
 * Japanese HTML under ja/, using the same rules the runtime uses:
 *
 *   el.innerHTML = T.ja[key]                for [data-i18n]
 *   el.placeholder = T.ja[key]              for [data-i18n-placeholder]
 *
 * Run:  node build-ja.mjs
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import vm from "node:vm";

const PAGES = ["", "crm", "web", "ads", "recovery", "about", "contact", "terms", "privacy", "accessibility"];
const ORIGIN = "https://hanjo.ai";

/*
 * Titles and descriptions live in <head> attributes, not in data-i18n content,
 * so the runtime never translated them and the dictionary has no keys for them
 * (except ads and recovery, which carry their own ja.page_title). Without these
 * the Japanese pages would surface English titles and snippets in search.
 */
const HEAD_JA = {
  "": {
    title: "アメリカの店舗集客・ホームページ制作を日本語で | hanjo",
    description: "アメリカの美容室・サロン・クリニックなどの店舗と、米国で販売する日本ブランドの集客を、日本語で支援します。ホームページ制作、Square予約フォーム、Google・Instagram広告、メール・SMS運用。メールでの相談は無料。ロサンゼルス拠点、全米対応。",
  },
  crm: {
    title: "米国向けKlaviyo・Shopifyメール運用代行を日本語で | hanjo CRM",
    description: "米国で販売する日本ブランドのメール・SMS運用を、日本語でのやり取りで代行します。Klaviyoの初期設定、英語コピー、デザイン、自動フローの構築まで一貫対応。ロサンゼルス拠点、全米対応。",
  },
  web: {
    title: "アメリカのホームページ制作・Shopify構築を日本語で | hanjo Web",
    description: "アメリカでのホームページ制作を日本語で相談できます。日本語・英語サイト、Square連携の予約ページ、ランディングページ、米国向けShopifyストアまで、構成・文章・デザイン・実装を一貫対応。Shopifyパートナー。",
  },
  ads: {
    description: "アメリカで、日本語で相談できるGoogle広告・Meta（Instagram・Facebook）広告の運用。実際の予約・購入・再来店のデータを広告に戻し、来てほしいお客様に配信を集中させます。サロン・スパ・クリニックに対応。",
  },
  recovery: {
    description: "アメリカの美容室・サロン・スパ・クリニック向け。予約フォームの作り直しと、SMS・メールの自動フォローで、途中で離れた予約を売上に戻します。初期費用・月額費用ゼロの完全成果報酬。日本語対応。",
  },
  about: {
    title: "会社概要 | アメリカの集客を日本語で支援するhanjo",
    description: "ロサンゼルスを拠点に、アメリカの店舗や日本ブランドの集客を日本語と英語で支援するhanjoの会社概要。代表は中山 慧。",
  },
  contact: {
    title: "お問い合わせ（日本語対応） | hanjo",
    description: "ホームページ制作、集客、広告、メール運用のご相談を日本語で承ります。フォームは1分ほど、メールでご返信します。相談は無料です。",
  },
  terms: {
    title: "利用規約 · hanjo · ロサンゼルス",
    description: "hanjo.ai ウェブサイトの利用規約。",
  },
  privacy: {
    title: "プライバシーポリシー · hanjo · ロサンゼルス",
    description: "hanjo.ai ウェブサイトのプライバシーポリシー。",
  },
  accessibility: {
    title: "アクセシビリティ · hanjo · ロサンゼルス",
    description: "hanjo.ai のアクセシビリティ方針。WCAG 2.1 AA を目標とした対応内容と、不具合のご連絡方法。",
  },
};

/* ── extract the T dictionary by evaluating just that declaration ── */
function extractDict(html, file) {
  const start = html.search(/\b(?:const|var|let)\s+T\s*=\s*\{/);
  if (start === -1) throw new Error(`${file}: no T dictionary found`);
  const braceStart = html.indexOf("{", start);
  let depth = 0, i = braceStart, inStr = null, esc = false;
  for (; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") inStr = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { i++; break; }
  }
  const literal = html.slice(braceStart, i);
  return vm.runInNewContext(`(${literal})`);
}

/* ── find the close tag matching an already-open tag, honouring nesting ── */
function matchingClose(html, tag, from) {
  const open = new RegExp(`<${tag}\\b`, "gi");
  const close = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 1, pos = from;
  while (depth > 0) {
    open.lastIndex = pos;
    close.lastIndex = pos;
    const o = open.exec(html);
    const c = close.exec(html);
    if (!c) return -1;
    if (o && o.index < c.index) { depth++; pos = o.index + o[0].length; }
    else if (--depth === 0) return c.index;
    else pos = c.index + c[0].length;
  }
  return -1;
}

/* ── swap innerHTML for every [data-i18n] that has a Japanese string ── */
function applyI18n(html, ja, stats) {
  const re = /<([a-zA-Z][\w-]*)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*?>/g;
  let out = "", pos = 0, m;
  while ((m = re.exec(html)) !== null) {
    if (m.index < pos) continue;                 // inside a region already rewritten
    const [tagText, tag, key] = m;
    if (tagText.endsWith("/>")) continue;        // self-closing, nothing to replace
    const innerStart = m.index + tagText.length;
    const closeAt = matchingClose(html, tag, innerStart);
    if (closeAt === -1) { stats.unmatched.push(key); continue; }
    const value = ja[key];
    if (value === undefined) { stats.missing.push(key); continue; }
    out += html.slice(pos, innerStart) + value;
    pos = closeAt;
    stats.replaced++;
    re.lastIndex = closeAt;
  }
  return out + html.slice(pos);
}

/* ── placeholders are attribute values, not content ── */
function applyPlaceholders(html, ja, stats) {
  return html.replace(
    /<([a-zA-Z][\w-]*)\b([^>]*?)\sdata-i18n-placeholder="([^"]+)"([^>]*?)>/g,
    (whole, tag, pre, key, post) => {
      const value = ja[key];
      if (value === undefined) { stats.missing.push(key); return whole; }
      const esc = value.replace(/"/g, "&quot;");
      const rebuilt = `<${tag}${pre} data-i18n-placeholder="${key}"${post}>`;
      return /\splaceholder="/.test(rebuilt)
        ? rebuilt.replace(/\splaceholder="[^"]*"/, ` placeholder="${esc}"`)
        : rebuilt.replace(`<${tag}`, `<${tag} placeholder="${esc}"`);
    }
  );
}

const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/* ── JSON-LD: FAQ from the same keys as the visible FAQ, plus URL and language ── */
const plain = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function localiseJsonLd(html, source, ja, jaUrl, head) {
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (whole, a, body, z) => {
    const data = JSON.parse(body);
    if (data["@type"] === "FAQPage") {
      for (const q of data.mainEntity) {
        const at = source.indexOf(`">${q.name}</summary>`);
        const key = at === -1 ? null : source.slice(0, at).match(/data-i18n="([^"]+)$/)?.[1];
        const answerKey = key?.replace(/-h$/, "-p").replace(/_h3$/, "_p");
        if (!ja[key] || !ja[answerKey] || key === answerKey) throw new Error(`FAQ has no Japanese text: ${q.name}`);
        q.name = plain(ja[key]);
        q.acceptedAnswer.text = plain(ja[answerKey]);
      }
      data.url = jaUrl;
      data.inLanguage = "ja";
    } else if (["Service", "AboutPage", "ContactPage"].includes(data["@type"])) {
      data.url = jaUrl;
      if (head.description) data.description = head.description;
      if (data.inLanguage) data.inLanguage = "ja";
    } else return whole;
    return `${a}\n${JSON.stringify(data, null, 2)}\n  ${z}`;
  });
}

function localise(html, ja, path, head, stats) {
  const source = html;
  html = applyI18n(html, ja, stats);
  html = applyPlaceholders(html, ja, stats);

  // <html lang> drives the JA typography rules on most pages; ads and recovery
  // key off body.lang-ja instead, so set both.
  html = html.replace(/<html([^>]*?)\slang="[^"]*"/, '<html$1 lang="ja"');
  html = html.replace(/<body\b([^>]*?)class="([^"]*)"/, '<body$1class="$2 lang-ja"');
  if (!/<body\b[^>]*class=/.test(html)) html = html.replace(/<body\b/, '<body class="lang-ja"');

  // ads and recovery carry their own ja.page_title; everything else uses HEAD_JA.
  const title = ja.page_title || head.title;
  if (title) {
    html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`);
    html = html.replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${attr(title)}$2`);
    html = html.replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${attr(title)}$2`);
  }
  if (head.description) {
    const d = attr(head.description);
    html = html.replace(/(<meta name="description" content=")[^"]*(")/, `$1${d}$2`);
    html = html.replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${d}$2`);
    html = html.replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${d}$2`);
  }

  // ads and recovery paint their language pill from JS. Static output should
  // already read the way the script would leave it.
  html = html.replace(
    /(<button[^>]*id="lang-pill"[^>]*>)[\s\S]*?(<\/button>)/,
    "$1EN$2"
  );
  html = html.replace(/(<button[^>]*id="btn-en"[^>]*)\sclass="lang-btn active"/, '$1 class="lang-btn"');
  html = html.replace(/(<button[^>]*id="btn-ja"[^>]*)\sclass="lang-btn"/, '$1 class="lang-btn active"');
  html = html.replace(/(<button[^>]*id="btn-en"[^>]*)aria-pressed="true"/, '$1aria-pressed="false"');
  html = html.replace(/(<button[^>]*id="btn-ja"[^>]*)aria-pressed="false"/, '$1aria-pressed="true"');

  // This page's own canonical is the /ja/ URL; the alternates stay reciprocal.
  const jaUrl = `${ORIGIN}/ja${path}`;
  html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${jaUrl}$2`);
  html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${jaUrl}$2`);
  html = html.replace(
    /(<meta property="og:type"[^>]*>)/,
    `$1\n  <meta property="og:locale" content="ja_JP" />`
  );

  // Structured data must match the Japanese text on the page, not the English source.
  html = localiseJsonLd(html, source, ja, jaUrl, head);

  // The footer language link points back at the English page.
  html = html.replace(/(<a class="ft-lang" href=")[^"]*(" hreflang=")ja(")/, `$1${ORIGIN}${path}$2en$3`);

  // Keep visitors inside /ja/ when they click through.
  html = html.replace(/(<a\b[^>]*\shref=")\/(?!\/)([^"]*)(")/g, (whole, a, rest, b) => {
    if (/^(ja|en)(\/|$)/.test(rest)) return whole;
    return `${a}/ja/${rest}${b}`;
  });

  return html;
}

let total = 0;
if (existsSync("ja")) rmSync("ja", { recursive: true });
for (const page of PAGES) {
  const src = page ? `${page}/index.html` : "index.html";
  const path = page ? `/${page}/` : "/";
  const html = readFileSync(src, "utf8");
  const dict = extractDict(html, src);
  if (!dict.ja) throw new Error(`${src}: dictionary has no ja block`);

  const stats = { replaced: 0, missing: [], unmatched: [] };
  const out = localise(html, dict.ja, path, HEAD_JA[page] || {}, stats);

  const dest = join("ja", page, "index.html");
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, out, "utf8");
  total += stats.replaced;

  const notes = [];
  if (stats.missing.length) notes.push(`${stats.missing.length} key(s) with no ja string`);
  if (stats.unmatched.length) notes.push(`${stats.unmatched.length} unmatched tag(s)`);
  console.log(
    `${dest.padEnd(26)} ${String(stats.replaced).padStart(3)} strings` +
    (notes.length ? `  (${notes.join(", ")})` : "")
  );
  if (stats.unmatched.length) console.log(`    unmatched: ${stats.unmatched.join(", ")}`);
}
/*
 * Pages that exist only in Japanese. The source in ja-only/ holds a <style> and
 * a <main>; header, footer and scripts come from the built /ja/web/ page, so
 * they stay identical. No hreflang: there is no English twin to point at.
 */
const JA_ONLY = {
  salon: {
    title: "アメリカの美容室・サロンの集客とSquare予約を日本語で | hanjo",
    description: "アメリカの美容室・ヘッドスパ・エステ・ネイルサロンの集客を日本語で支援します。Squareにつながる予約フォーム、英語と日本語のホームページ、Google・Instagram広告、再来店のメールまで。予約フォームは初期費用・月額費用なしの成果報酬です。",
    service: "美容室・サロンの集客と予約の支援",
    serviceType: "サロンの集客、予約フォーム、ホームページ制作",
    english: `${ORIGIN}/en/recovery/`,
  },
  "us-ec": {
    title: "日本ブランドのアメリカ販売・越境ECを日本語で支援 | hanjo",
    description: "アメリカで販売したい日本のブランドを、日本語で支援します。現地の市場調査、Shopifyストアの構築、英語の商品説明、Google・Instagram広告、Klaviyoのメール運用まで。拠点はロサンゼルス。費用は着手前にメールでお伝えします。",
    service: "日本ブランドのアメリカ販売の支援",
    serviceType: "アメリカ現地の市場調査、Shopifyストア構築、英語コピー、広告運用、メール運用",
    english: `${ORIGIN}/en/crm/`,
  },
};

for (const [page, head] of Object.entries(JA_ONLY)) {
  const src = readFileSync(join("ja-only", `${page}.html`), "utf8");
  const style = src.match(/<style>([\s\S]*?)<\/style>/)[1];
  const main = src.match(/<main[\s\S]*<\/main>/)[0];
  const url = `${ORIGIN}/ja/${page}/`;
  const swap = (html, re, value) => {
    if (!re.test(html)) throw new Error(`${page}: nothing matches ${re}`);
    return html.replace(re, value);
  };
  let html = readFileSync("ja/web/index.html", "utf8");
  html = swap(html, /<main[\s\S]*<\/main>/, () => main);
  html = swap(html, /<\/style>/, () => `${style}</style>`);
  html = swap(html, /<title>[\s\S]*?<\/title>/, `<title>${head.title}</title>`);
  for (const p of ["og:title", "twitter:title"]) html = swap(html, new RegExp(`(<meta (?:property|name)="${p}" content=")[^"]*`), `$1${attr(head.title)}`);
  for (const p of ["description", "og:description", "twitter:description"]) html = swap(html, new RegExp(`(<meta (?:property|name)="${p}" content=")[^"]*`), `$1${attr(head.description)}`);
  html = swap(html, /(<link rel="canonical" href=")[^"]*/, `$1${url}`);
  html = swap(html, /(<meta property="og:url" content=")[^"]*/, `$1${url}`);
  html = html.replace(/\s*<link rel="alternate" hreflang="[^>]*>/g, "");

  // Both language controls lead to the closest English page.
  html = swap(html, /<a class="ft-lang"[^>]*>/, `<a class="ft-lang" href="${head.english}">`);
  html = swap(html, /(<button class="lang-toggle" onclick=")[^"]*/, `$1location.href='${head.english}'`);

  const faq = [...main.matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(([, q, a]) => ({
    "@type": "Question", name: plain(q), acceptedAnswer: { "@type": "Answer", text: plain(a) },
  }));
  const ld = [
    { "@context": "https://schema.org", "@type": "Service", name: head.service, description: head.description, url,
      serviceType: head.serviceType, areaServed: { "@type": "Country", name: "United States" },
      provider: { "@type": "Organization", name: "hanjo", url: ORIGIN } },
    { "@context": "https://schema.org", "@type": "FAQPage", url, inLanguage: "ja", mainEntity: faq },
  ];
  let n = 0;
  html = html.replace(/(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/g, (_, a, z) => `${a}\n${JSON.stringify(ld[n++], null, 2)}\n  ${z}`);
  if (n !== ld.length) throw new Error(`${page}: expected ${ld.length} JSON-LD blocks, found ${n}`);

  mkdirSync(join("ja", page), { recursive: true });
  writeFileSync(join("ja", page, "index.html"), html, "utf8");
  console.log(`ja/${page}/index.html  Japanese only, ${faq.length} questions`);
}
console.log(`\n${PAGES.length} Japanese pages written, ${total} strings applied.`);
