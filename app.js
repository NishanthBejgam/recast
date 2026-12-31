/* ReCast — one X post in, five platform-native versions out.
   Everything is deterministic and runs in the browser: no model, no upload.

   The parser reads the post the way a deal post is usually written — headline
   first, then `Label: value` lines, bullets, a link and a row of hashtags —
   and each platform writer decides what that structure should look like there:
   WhatsApp gets *bold* and ```code```, Instagram loses the links and gains a
   hashtag block below the fold, LinkedIn gets a bold hook and five tags at
   most, Reddit gets a title and a Markdown table, Threads gets plain text cut
   into posts of 500 characters. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  /* ---------------- settings ---------------- */
  const DEFAULTS = {
    waFoot: '',
    igFoot: 'Follow @yourcardjourney for daily card deals',
    igLink: '🔗 Link in bio',
    igTags: '#YourCardJourney #CreditCards #Deals #Offers #India #Cashback #SaveMoney',
    liFoot: 'Follow YourCardJourney for more.',
    liTags: '#CreditCards #PersonalFinance #Deals',
  };
  // The "Shared by YourCardJourney" line is never wanted, from saved settings or from the post itself.
  const noCredit = (t) => t.replace(/^[^\p{L}\p{N}\n]*shared by[^\p{L}\p{N}\n]*YourCardJourney[^\p{L}\p{N}\n]*$/gimu, '');
  let settings = { ...DEFAULTS };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('rc.settings') || '{}')); } catch (e) { /* ignore */ }
  // The old default sign-off carried a Reddit line; drop it from settings saved with it.
  ['waFoot', 'igFoot', 'liFoot'].forEach((k) => { settings[k] = noCredit(String(settings[k] || '')).replace(/Have questions! Discuss here,?\s*https:\/\/www\.reddit\.com\/r\/YCJOfficial\/?\s*/gi, '').trim(); });

  /* ---------------- regexes ---------------- */
  const RX = {
    url: /\bhttps?:\/\/[^\s<>()]+|\bwww\.[^\s<>()]+|\b(?:amzn\.to|amzn\.in|bit\.ly|fkrt\.(?:it|cc)|myntr\.it|ajio\.me|tinyurl\.com|t\.co|cutt\.ly)\/[^\s<>()]+/gi,
    tag: /(^|[\s(])#(?![\p{N}_]+(?![\p{L}\p{N}_]))([\p{L}\p{N}_]+)/gu,
    tagOnly: /^(?:\s*#(?![\p{N}_]+(?![\p{L}\p{N}_]))[\p{L}\p{N}_]+\s*)+$/u,
    mention: /(^|[\s(])@([A-Za-z0-9_]{2,})/g,
    bullet: /^\s*(?:[-*•▪▫◦➤➜→›»✅✔️✔☑️🔥💥⚡️⚡🎯👉👇✨🔹🔸🟢🟣🟠🔴⭐️⭐📌🛒💳🎁🏷️🏷]+|\d{1,2}[.)])\s+(.+)$/u,
    kv: /^\s*([^:\n.!?]{1,32}?)\s*:\s+(.+)$/,
    price: /(?:₹|Rs\.?\s?|INR\s?)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|L|lakh|cr))?/g,
    pct: /\b\d{1,3}(?:\.\d+)?\s?%(?:\s?(?:off|OFF|Off|cashback|Cashback|CB|discount))?/g,
    code: /\b(?:code|coupon|promo|promo\s?code|use)\s*[:\-–]?\s*([A-Z][A-Z0-9]{3,})\b/gi,
    // "5 orders", "4 Amazon accounts", "×4", "2 days", "3x" — quantities that decide the deal
    qty: /(?:[×x]\s?\d+|\b\d+(?:,\d{3})*\s?(?:[×x]|times)\b|\b\d+(?:,\d{3})*(?:\s[A-Za-z]+)?\s(?:orders?|accounts?|users?|cards?|txns?|transactions?|days?|hours?|hrs|mins?|minutes?|weeks?|months?|coins?|units?|pcs|pieces?|vouchers?|slots?|seats?|gm|grams?|kg|litres?)\b)/gi,
    // dates and deadlines
    date: /\b(?:\d{1,2}(?:st|nd|rd|th)?\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*(?:\s\d{2,4})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s\d{1,2}(?:st|nd|rd|th)?(?:,?\s\d{4})?|today only|tonight|midnight|till midnight|this weekend|last day|ends today|ends tonight)\b/gi,
    // deal words a reader scans for
    hot: /\b(?:LIVE(?:\snow)?|is live|now live|free(?:\sdelivery|\sshipping)?|flat|instant discount|cashback|cash back|no[-\s]cost EMI|buy\s\d\sget\s\d|BOGO|limited (?:time|stock|period)|expir(?:es|ing|y)|valid (?:till|until|on)|lowest (?:ever|price)|all[-\s]time low|price drop|stackable|extra (?:\d+%\s)?off|per (?:account|card|user|order|month)|max(?:imum)?(?:\scap)?|min(?:imum)?(?:\sorder|\sspend)?|first (?:\d+\s)?(?:orders?|users?|time)|new users?|exclusive|only)\b/gi,
    emoji: /[\p{Extended_Pictographic}️‍]/gu,
    // Same link rule as emphasis.js, bare domains included - used to make links clickable.
    link: /\bhttps?:\/\/[^\s<>()]+|\bwww\.[^\s<>()]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,24}\/[^\s<>()]*|\b(?:[a-z0-9-]+\.)+(?:com|in|store|live|app|net|org|io|shop)\b/gi,
  };
  const HAS_EMOJI = /\p{Extended_Pictographic}/u;
  const HAS_URL = /https?:\/\/|www\./i;

  /* ---------------- parse ---------------- */
  // Apps only make full addresses clickable for sure, so bare ones get https://.
  // A shop name in a sentence ("on Amazon.in") is not a link and stays as typed.
  function fullLinks(line) {
    return line.replace(RX.link, (u, at) => {
      const alone = !/[\p{L}\p{N}]/u.test(line.slice(0, at) + line.slice(at + u.length));
      const isLink = u.includes('/') || u.split('.').length > 2 || alone;
      return /^https?:/i.test(u) || /[@\w.-]$/.test(line.slice(0, at)) || !isLink ? u : 'https://' + u;
    });
  }

  function parse(text) {
    const raw = noCredit(text.replace(/\r/g, '')).replace(/\[(#[\p{L}\p{N}_]+)\]\([^()\s]*\)/gu, '$1').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
      .split('\n').map(fullLinks).join('\n');
    const lines = raw.split('\n');
    const items = [];
    for (const line of lines) {
      if (!line.trim()) { items.push({ t: 'blank' }); continue; }
      const s = line.trim();
      const urls = s.match(RX.url) || [];
      if (urls.length === 1 && s.replace(RX.url, '').trim().replace(/^[👉🔗➡️→:\s-]+|[\s.]+$/g, '') === '') { items.push({ t: 'url', url: urls[0], text: s }); continue; }
      if (RX.tagOnly.test(s)) { items.push({ t: 'tags', text: s }); continue; }
      const b = s.match(RX.bullet);
      if (b) { items.push({ t: 'bullet', text: b[1].trim(), glyph: s.slice(0, s.indexOf(b[1])).trim() }); continue; }
      const kv = s.match(RX.kv);
      if (kv && !HAS_URL.test(kv[1]) && !/^https?$/i.test(kv[1])) { items.push({ t: 'kv', key: kv[1].trim(), val: kv[2].trim(), text: s }); continue; }
      items.push({ t: 'text', text: s });
    }
    // Headline = first line that carries words (not a bare link or tag row).
    let head = -1;
    for (let i = 0; i < items.length; i++) { if (['text', 'kv', 'bullet'].includes(items[i].t)) { head = i; break; } }
    let headline = head >= 0 ? items[head].text : '';
    const body = items.filter((_, i) => i !== head);
    // A post written as one paragraph: the first sentence is the hook, the rest is body.
    if (head >= 0 && items[head].t === 'text' && (headline.match(/\S+/g) || []).length > 16) {
      const m = headline.match(/^(.{12,}?[.!?])(?:\s+)(?=\S)/);
      if (m && (headline.slice(m[0].length).match(/\S+/g) || []).length >= 4) {
        body.unshift({ t: 'text', text: headline.slice(m[0].length).trim() });
        headline = m[1].trim();
      }
    }
    // trim leading/trailing blanks of body
    while (body.length && body[0].t === 'blank') body.shift();
    while (body.length && body[body.length - 1].t === 'blank') body.pop();

    const tags = uniq([...raw.matchAll(RX.tag)].map((m) => m[2]));
    const urls = uniq(raw.match(RX.url) || []);
    const mentions = uniq([...raw.matchAll(RX.mention)].map((m) => m[2]));
    const codes = uniq([...raw.matchAll(RX.code)].map((m) => m[1]));
    return { raw, headline, body, tags, urls, mentions, codes };
  }
  const uniq = (a) => [...new Set(a)];
  const isCodeKey = (k) => /\b(code|coupon|promo|voucher)\b/i.test(k);

  /* ---------------- shared helpers ---------------- */
  // Drop the # but keep the word, so "#Myntra sale" reads "Myntra sale". #ad stays: it is a label.
  const detag = (s) => s.replace(RX.tag, (m, pre, w) => (/^ad$/i.test(w) ? m : pre + w));
  const stripTrailingTags = (s) => s.replace(/(\s*#(?![\p{N}_]+(?![\p{L}\p{N}_]))[\p{L}\p{N}_]+)+\s*$/u, '').trim();
  const demention = (s) => s.replace(RX.mention, '$1$2');
  const stripEmoji = (s) => s.replace(RX.emoji, '').replace(/\s{2,}/g, ' ').trim();
  const stripUrls = (s) => s.replace(RX.url, '').replace(/\s{2,}/g, ' ').trim();
  // Hand-written WhatsApp *bold* in the source: drop the stars for platforms with no
  // bold, turn them into Markdown for Reddit.
  const STAR = /(^|[\s(])\*([^*\n]+?)\*(?=[\s.,!?:;)]|$)/g;
  const unstar = (s) => s.replace(STAR, '$1$2');
  const mdstar = (s) => s.replace(STAR, '$1**$2**');

  // All emphasis decisions live in emphasis.js (RCEmph). This wrapper keeps the
  // writers short: emph(line, format, kind).
  const EF = RCEmph.FORMATS;
  const emph = (line, F, kind, profile) => RCEmph.emphasize(line, F, { kind: kind || 'text', profile: profile || 'rich' });

  /* ---------------- writers ---------------- */
  function toWhatsApp(p) {
    const F = EF.whatsapp, B = F.b, C = F.c;
    const out = [];
    const notes = [];
    if (p.headline) out.push(emph(demention(detag(stripTrailingTags(p.headline))), F, 'head'));
    if (p.body.length) out.push('');
    let lastBlank = false;
    for (const it of p.body) {
      if (it.t === 'blank') { if (!lastBlank) out.push(''); lastBlank = true; continue; }
      lastBlank = false;
      if (it.t === 'tags') continue;
      if (it.t === 'url') { out.push(`👉 ${it.url}`); continue; }
      if (it.t === 'kv') { out.push(`${B(it.key + ':')} ${isCodeKey(it.key) ? C(it.val) : emph(demention(detag(it.val)), F, 'kv')}`); continue; }
      if (it.t === 'bullet') { const g = /^[\d.)]+$/.test(it.glyph) || HAS_EMOJI.test(it.glyph) ? it.glyph : '•'; out.push(`${g} ${emph(demention(detag(it.text)), F, 'bullet')}`); continue; }
      out.push(emph(demention(detag(it.text)), F, 'text'));
    }
    if (p.tags.length) notes.push(`${p.tags.length} hashtag${p.tags.length > 1 ? 's' : ''} dropped`);
    if (settings.waFoot.trim()) { out.push(''); out.push(settings.waFoot.trim()); }
    return { text: tidy(out), note: notes.join(' · '), limit: 65536 };
  }

  function toInstagram(p) {
    const out = [];
    const notes = [];
    const plain = (s) => unstar(stripUrls(demention(detag(s))));
    const F = EF.unicode;
    const em = (s, kind) => emph(plain(s), F, kind, 'light');
    if (p.headline) out.push(em(stripTrailingTags(p.headline), 'head'));
    if (p.body.length) out.push('');
    let lastBlank = false;
    for (const it of p.body) {
      if (it.t === 'blank') { if (!lastBlank) out.push(''); lastBlank = true; continue; }
      lastBlank = false;
      if (it.t === 'tags' || it.t === 'url') continue;
      if (it.t === 'kv') { out.push(`${it.key} ➜ ${em(it.val, 'kv')}`); continue; }
      if (it.t === 'bullet') { const g = HAS_EMOJI.test(it.glyph) ? it.glyph : '✔️'; out.push(`${g} ${em(it.text, 'bullet')}`); continue; }
      const t = plain(it.text); if (t) out.push(em(it.text, 'text'));
    }
    if (p.urls.length) { out.push(''); out.push(settings.igLink.trim() || '🔗 Link in bio'); notes.push(`${p.urls.length} link${p.urls.length > 1 ? 's' : ''} → "link in bio"`); }
    if (settings.igFoot.trim()) { out.push(''); out.push(settings.igFoot.trim()); }
    const tags = uniq([...p.tags, ...tagList(settings.igTags)]).slice(0, 30);
    if (tags.length) { out.push('.', '.', '.'); out.push(tags.map((t) => '#' + t).join(' ')); notes.push(`${tags.length}/30 hashtags`); }
    return { text: tidy(out), note: notes.join(' · '), limit: 2200 };
  }

  function toLinkedIn(p) {
    const out = [];
    const plain = (s) => unstar(demention(detag(s)));
    const F = EF.unicode;
    const em = (s, kind) => emph(plain(s), F, kind, 'light');
    if (p.headline) out.push(em(stripTrailingTags(p.headline), 'head'));
    if (p.body.length) out.push('');
    let lastBlank = false;
    for (const it of p.body) {
      if (it.t === 'blank') { if (!lastBlank) out.push(''); lastBlank = true; continue; }
      lastBlank = false;
      if (it.t === 'tags') continue;
      if (it.t === 'url') { out.push(`🔗 ${it.url}`); continue; }
      if (it.t === 'kv') { out.push(`${it.key}: ${em(it.val, 'kv')}`); continue; }
      if (it.t === 'bullet') { out.push(`→ ${em(it.text, 'bullet')}`); continue; }
      out.push(em(it.text, 'text'));
    }
    if (settings.liFoot.trim()) { out.push(''); out.push(settings.liFoot.trim()); }
    const tags = uniq([...p.tags, ...tagList(settings.liTags)]).slice(0, 5);
    if (tags.length) { out.push(''); out.push(tags.map((t) => '#' + t).join(' ')); }
    return { text: tidy(out), note: tags.length ? `${tags.length}/5 hashtags` : '', limit: 3000 };
  }

  function toReddit(p) {
    const F = EF.reddit, B = F.b, C = F.c;
    const md = (s, kind) => emph(demention(detag(s)), F, kind || 'text');
    const title = unstar(stripEmoji(demention(detag(stripUrls(stripTrailingTags(p.headline)))))).replace(/[.!:\s]+$/, '').slice(0, 300);
    const out = [];
    let kvRun = [];
    const flushKv = () => {
      if (!kvRun.length) return;
      const val = (k) => isCodeKey(k.key) ? C(k.val) : md(k.val, 'kv');
      if (kvRun.length === 1) { out.push(`${B(kvRun[0].key + ':')} ${val(kvRun[0])}`, ''); }
      else { out.push('| Detail | Value |', '|---|---|'); for (const k of kvRun) out.push(`| ${k.key} | ${val(k).replace(/\|/g, '\\|')} |`); out.push(''); }
      kvRun = [];
    };
    let listOpen = false;
    for (const it of p.body) {
      if (it.t === 'kv') { if (listOpen) { out.push(''); listOpen = false; } kvRun.push(it); continue; }
      flushKv();
      if (it.t === 'blank') { if (listOpen) { out.push(''); listOpen = false; } continue; }
      if (it.t === 'tags') continue;
      if (it.t === 'url') { if (listOpen) { out.push(''); listOpen = false; } out.push(it.url, ''); continue; }
      if (it.t === 'bullet') { out.push(`- ${md(it.text, 'bullet')}`); listOpen = true; continue; }
      if (listOpen) { out.push(''); listOpen = false; }
      out.push(md(it.text), '');
    }
    flushKv();
    const notes = [];
    if (p.tags.length) notes.push('hashtags removed');
    if (p.body.some((i) => i.t === 'kv')) notes.push('labels → table');
    return { text: tidy(out), title, note: notes.join(' · '), limit: 40000 };
  }

  /* Threads: 500 characters a post, one topic tag, no bold. Longer posts become a
     chain, cut between paragraphs, then lines, then sentences, then words, so a
     link is never broken. Threads counts an emoji by its bytes. */
  const TH_MAX = 500;
  const thLen = (s) => [...s].reduce((n, c) => n + (/\p{Extended_Pictographic}/u.test(c) ? new TextEncoder().encode(c).length : 1), 0);
  function thSplit(text, max) {
    const cuts = [['\n\n', /\n{2,}/], ['\n', /\n/], [' ', /(?<=[.!?])\s+/], [' ', /\s+/]];
    const pack = (s, level) => {
      if (thLen(s) <= max) return [s];
      if (level === cuts.length) { const c = [...s], a = []; while (c.length) a.push(c.splice(0, 120).join('')); return a; }
      const [glue, rx] = cuts[level];
      const parts = [];
      let cur = '';
      for (const piece of s.split(rx).filter(Boolean)) {
        if (cur && thLen(cur + glue + piece) <= max) { cur += glue + piece; continue; }
        if (cur) parts.push(cur);
        const sub = pack(piece, level + 1);
        parts.push(...sub.slice(0, -1)); cur = sub[sub.length - 1];
      }
      if (cur) parts.push(cur);
      return parts;
    };
    return pack(text, 0);
  }
  function toThreads(p) {
    const plain = (s) => unstar(demention(detag(s)));
    const out = [];
    if (p.headline) out.push(plain(stripTrailingTags(p.headline)));
    if (p.body.length) out.push('');
    for (const it of p.body) {
      if (it.t === 'blank') out.push('');
      else if (it.t === 'tags') continue;
      else if (it.t === 'url') out.push(it.url);
      else if (it.t === 'kv') out.push(`${it.key}: ${plain(it.val)}`);
      else if (it.t === 'bullet') out.push(`${/^[\d.)]+$/.test(it.glyph) || HAS_EMOJI.test(it.glyph) ? it.glyph : '•'} ${plain(it.text)}`);
      else out.push(plain(it.text));
    }
    // The topic (topics.js) does the job of a hashtag here, so only an #ad label stays in the text.
    const ad = p.tags.some((t) => /^ad$/i.test(t));
    const text = tidy(out);
    let parts = thSplit(text, TH_MAX);
    const foot = ad && !/(^|\s)#ad\b/i.test(parts[0]) ? '\n\n#ad' : '';
    if (foot && thLen(parts[0] + foot) > TH_MAX) parts = thSplit(text, TH_MAX - thLen(foot));
    parts[0] += foot;
    return { parts, topic: RCTopics.choose(p.headline, p.raw), text: parts.join('\n\n———\n\n'), note: parts.length > 1 ? `${parts.length} posts in a chain` : '' };
  }

  const tagList = (s) => (s || '').split(/[\s,]+/).map((t) => t.replace(/^#/, '')).filter(Boolean);
  function tidy(lines) { return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(); }
  const uniBold = RCEmph.uniBold;

  /* ---------------- preview renderers (text → safe HTML) ---------------- */
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // A full stop or comma after a link ends the sentence, not the link.
  const splitTrail = (u) => { const m = u.match(/[.,!?:]+$/); return m ? [u.slice(0, -m[0].length), m[0]] : [u, '']; };
  const linkify = (h) => h.replace(RX.link, (m) => {
    const [u, tail] = splitTrail(m); const href = u.replace(/&amp;/g, '&');
    return `<a href="${esc(/^https?:/i.test(href) ? href : 'https://' + href)}" target="_blank" rel="noopener">${u}</a>${tail}`;
  });
  // Reddit's Markdown editor only auto-links http(s) and www - a bare domain needs [text](url).
  const mdLinks = (md) => md.replace(RX.link, (m) => {
    const [u, tail] = splitTrail(m);
    return /^(?:https?:\/\/|www\.)/i.test(u) ? m : `[${u}](https://${u})${tail}`;
  });
  function waHtml(t) {
    let h = esc(t);
    h = h.replace(/```([\s\S]+?)```/g, '<code>$1</code>');
    h = h.replace(/(^|[\s>])\*([^*\n]+?)\*(?=[\s<.,!?:;)]|$)/g, '$1<b>$2</b>');
    h = h.replace(/(^|[\s>])_([^_\n]+?)_(?=[\s<.,!?:;)]|$)/g, '$1<i>$2</i>');
    h = h.replace(/(^|[\s>])~([^~\n]+?)~(?=[\s<.,!?:;)]|$)/g, '$1<s>$2</s>');
    return linkify(h);
  }
  const tagHtml = (h) => h.replace(/(^|[\s(])#(?![\p{N}_]+(?![\p{L}\p{N}_]))([\p{L}\p{N}_]+)/gu, '$1<span class="tag">#$2</span>');
  const igHtml = (t) => tagHtml(esc(t));
  const liHtml = (t) => linkify(tagHtml(esc(t)));
  function rdHtml(md) {
    const lines = md.split('\n');
    let html = '', i = 0;
    // Bold first, then what is left of a single star is italic — otherwise an
    // italic span renders as literal asterisks in the preview.
    const inline = (s) => linkify(esc(s)
      .replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(>])\*([^*\n]+?)\*(?=[\s.,!?:;)<]|$)/g, '$1<i>$2</i>')
      .replace(/`([^`]+)`/g, '<code>$1</code>'));
    while (i < lines.length) {
      const l = lines[i];
      if (/^\|.*\|$/.test(l) && /^\|[-| ]+\|$/.test(lines[i + 1] || '')) {
        const cells = (r) => r.slice(1, -1).split('|').map((c) => c.trim());
        const head = cells(l); i += 2; let rows = '';
        while (i < lines.length && /^\|.*\|$/.test(lines[i])) { rows += '<tr>' + cells(lines[i]).map((c) => `<td>${inline(c.replace(/\\\|/g, '|'))}</td>`).join('') + '</tr>'; i++; }
        html += `<table><thead><tr>${head.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`; continue;
      }
      if (/^- /.test(l)) { let li = ''; while (i < lines.length && /^- /.test(lines[i])) { li += `<li>${inline(lines[i].slice(2))}</li>`; i++; } html += `<ul>${li}</ul>`; continue; }
      if (l.trim()) { html += `<p>${inline(l)}</p>`; }
      i++;
    }
    return html;
  }

  /* Reddit has two editors. The Markdown one understands **bold**; the rich-text
     one (the default now) pastes them as literal asterisks. This renders the same
     body for that editor: Unicode bold/italic, plain code, aligned table rows. */
  function mdToPlain(md) {
    const rows = [];
    const out = md.split('\n').map((l) => {
      if (/^\|[-| :]+\|$/.test(l)) return null;                       // table rule
      if (/^\|.*\|$/.test(l)) { const c = l.slice(1, -1).split('|').map((x) => x.trim().replace(/\\\|/g, '|')); rows.push(c); return { row: c }; }
      return l;
    });
    const widths = [];
    for (const r of rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] || 0, styleLen(c)); });
    return out.filter((l) => l !== null).map((l) => {
      if (l && l.row) return l.row.map((c, i) => pad(style(c), widths[i], i === l.row.length - 1)).join('  ').replace(/\s+$/, '');
      return style(l.replace(/^- /, '• '));
    }).join('\n').replace(/\n{2,}/g, '\n');   // the rich-text editor makes every line a paragraph: no empty ones between
  }
  const styleLen = (s) => s.replace(/\*\*|`|(^|[\s(])\*|\*(?=[\s.,!?:;)]|$)/g, '').length;
  function style(s) {
    return s
      .replace(/\*\*([^*]+?)\*\*/g, (_, x) => RCEmph.uniBold(x))
      .replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s.,!?:;)]|$)/g, (_, p, x) => p + RCEmph.uniItalic(x))
      .replace(/`([^`]+)`/g, '$1');
  }
  const pad = (s, w, last) => (last ? s : s + ' '.repeat(Math.max(0, w - [...s].length)));

  /* ---------------- state + DOM ---------------- */
  const src = $('src'), convertBtn = $('convertBtn'), paneX = $('paneX'), out = $('out'), outEmpty = $('outEmpty');
  const state = { converted: null, locked: false, done: new Set(), active: 'wa', rdMode: 'plain' };
  const PLATFORMS = ['wa', 'ig', 'li', 'rd', 'th'];
  const NAMES = { wa: 'WhatsApp', ig: 'Instagram', li: 'LinkedIn', rd: 'Reddit', th: 'Threads' };

  try { src.value = localStorage.getItem('rc.draft') || ''; } catch (e) { /* ignore */ }
  // Reddit defaults everyone to the rich-text editor, which shows pasted ** literally.
  try { state.rdMode = localStorage.getItem('rc.rdMode') || 'plain'; } catch (e) { /* ignore */ }

  // The box grows with the post, like the WhatsApp bubble does - never an inner scrollbar.
  function autosize() { src.style.height = 'auto'; src.style.height = Math.max(240, src.scrollHeight) + 'px'; }

  function updateCount() {
    autosize();
    const n = [...src.value].length;
    $('count').textContent = n;
    $('count').classList.toggle('over', n > 280);
    const arc = $('ringArc'); const frac = Math.min(1, n / 280);
    arc.setAttribute('stroke-dashoffset', String(59.7 * (1 - frac)));
    arc.setAttribute('stroke', n > 280 ? '#f4212e' : n > 260 ? '#ffd400' : '#1d9bf0');
    convertBtn.disabled = !src.value.trim();
    // Live hints about what the parser sees.
    const p = parse(src.value);
    const h = [];
    if (p.headline) h.push('headline ✓');
    const kv = p.body.filter((i) => i.t === 'kv').length; if (kv) h.push(`${kv} label${kv > 1 ? 's' : ''}`);
    const bl = p.body.filter((i) => i.t === 'bullet').length; if (bl) h.push(`${bl} bullet${bl > 1 ? 's' : ''}`);
    if (p.urls.length) h.push(`${p.urls.length} link${p.urls.length > 1 ? 's' : ''}`);
    if (p.tags.length) h.push(`${p.tags.length} #tag${p.tags.length > 1 ? 's' : ''}`);
    if (p.codes.length) h.push(`code ${p.codes.join(', ')}`);
    $('hints').innerHTML = h.map((x) => `<span>${esc(x)}</span>`).join('') + (n > 280 ? '<span class="warn">over 280 — fine for X Premium</span>' : '');
  }

  function convert(quiet) {
    const p = parse(src.value);
    if (!p.raw) return;
    const r = { wa: toWhatsApp(p), ig: toInstagram(p), li: toLinkedIn(p), rd: toReddit(p), th: toThreads(p) };
    state.converted = r; state.done.clear();
    // WhatsApp
    $('waPreview').innerHTML = waHtml(r.wa.text); $('waRaw').textContent = r.wa.text;
    setNote('wa', r.wa);
    // Instagram
    $('igPreview').innerHTML = igHtml(r.ig.text); $('igRaw').textContent = r.ig.text;
    setNote('ig', r.ig);
    // LinkedIn
    $('liPreview').innerHTML = liHtml(r.li.text); $('liRaw').textContent = r.li.text;
    setNote('li', r.li);
    // Reddit
    r.rd.plain = mdToPlain(r.rd.text);
    $('rdTitle').textContent = r.rd.title; $('rdPreview').innerHTML = rdHtml(r.rd.text);
    $('rdRaw').textContent = `TITLE:\n${r.rd.title}\n\nMARKDOWN BODY:\n${r.rd.text}\n\nRICH-TEXT BODY:\n${r.rd.plain}`;
    setNote('rd', r.rd); $('rdOpen').href = redditUrl(r.rd);
    // Threads
    renderThreads(r.th);

    outEmpty.hidden = true; out.hidden = false; out.classList.remove('is-stale'); $('stale').hidden = true;
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('is-done'));
    document.querySelectorAll('.copy').forEach((b) => { b.classList.remove('is-copied'); b.textContent = b.dataset.label || b.textContent; });
    refreshAll(); setLocked(true); renderProgress();
    if (!quiet) schedulePush();
    if (!quiet && matchMedia('(max-width: 960px)').matches) setTimeout(() => out.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }
  function setNote(k, r) {
    const n = [...r.text].length; const c = $(k + 'Count');
    c.textContent = `${n.toLocaleString()} chars`; c.classList.toggle('over', n > r.limit);
    $(k + 'Note').textContent = (n > r.limit ? `over the ${r.limit.toLocaleString()} limit · ` : '') + (r.note || '');
  }
  function setLocked(on) {
    state.locked = on; paneX.classList.toggle('is-locked', on);
    src.readOnly = on; $('lockPill').hidden = !on; $('lockedOverlay').hidden = !on;
  }
  function renderProgress() {
    const pr = $('progress'); pr.hidden = !state.converted;
    $('progressDots').innerHTML = PLATFORMS.map((p) => `<i class="${p}${state.done.has(p) ? ' on' : ''}"></i>`).join('');
    $('progressText').textContent = state.done.size === PLATFORMS.length ? `All ${PLATFORMS.length} posted 🎉` : `${state.done.size} of ${PLATFORMS.length} posted`;
    pr.classList.toggle('all', state.done.size === PLATFORMS.length);
  }
  function showTab(p) {
    state.active = p;
    document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.p === p)));
    document.querySelectorAll('.frame').forEach((f) => { f.hidden = f.dataset.p !== p; });
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { /* ignore */ }
      ta.remove(); return ok;
    }
  }
  // Rich copy for Reddit's rich-text editor: the HTML keeps links clickable, bold real
  // and one paragraph per line; apps that only take plain text get the plain version.
  async function copyRich(html, plain) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      return true;
    } catch (e) {
      const put = (ev) => { ev.clipboardData.setData('text/html', html); ev.clipboardData.setData('text/plain', plain); ev.preventDefault(); };
      document.addEventListener('copy', put, { once: true });
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { /* ignore */ }
      document.removeEventListener('copy', put);
      return ok || copyText(plain);
    }
  }
  let snackT;
  function snack(msg) { const s = $('snack'); s.textContent = msg; s.hidden = false; clearTimeout(snackT); snackT = setTimeout(() => { s.hidden = true; }, 2200); }

  /* ---------------- events ---------------- */
  src.addEventListener('input', () => {
    updateCount();
    try { localStorage.setItem('rc.draft', src.value); } catch (e) { /* ignore */ }
    if (state.converted) { out.classList.add('is-stale'); $('stale').hidden = false; drawAll(); }
    schedulePush(1200);
  });
  src.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !convertBtn.disabled) convert(); });
  convertBtn.addEventListener('click', convert);
  $('reconvertBtn').addEventListener('click', convert);
  $('editBtn').addEventListener('click', () => { setLocked(false); src.focus(); schedulePush(); });
  $('clearBtn').addEventListener('click', () => { src.value = ''; updateCount(); src.focus(); });

  // Master reset: back to a blank page - post, versions, lock, progress, draft.
  // Sign-off settings are kept; they are configuration, not work in progress.
  function clearOutputs() {
    state.converted = null; state.done.clear(); state.active = 'wa';
    setLocked(false); out.hidden = true; outEmpty.hidden = false; out.classList.remove('is-stale'); $('stale').hidden = true;
    PLATFORMS.forEach((k) => { $(k + 'Preview').innerHTML = ''; $(k + 'Raw').textContent = ''; $(k + 'Raw').hidden = true; });
    $('rdTitle').textContent = ''; refreshAll();
    document.querySelectorAll('.raw-toggle').forEach((b) => { b.textContent = 'Raw'; });
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('is-done'));
    document.querySelectorAll('.copy').forEach((b) => { b.classList.remove('is-copied'); b.textContent = b.dataset.label || b.textContent; });
    showTab('wa'); renderProgress();
  }
  function masterReset() {
    src.value = ''; try { localStorage.removeItem('rc.draft'); } catch (e) { /* ignore */ }
    clearOutputs(); updateCount(); window.scrollTo({ top: 0, behavior: 'smooth' }); src.focus();
    schedulePush();
    snack('Everything reset');
  }
  $('resetBtn').addEventListener('click', () => {
    if (!src.value.trim() && !state.converted) { snack('Already empty'); return; }
    if (confirm('Master reset? This clears the post, all five versions and the posted progress.')) masterReset();
  });
  $('pasteBtn').addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { src.value = t; src.dispatchEvent(new Event('input')); } }
    catch (e) { snack('Clipboard blocked — press Ctrl+V in the box'); src.focus(); }
  });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.p)));
  document.querySelectorAll('.rd-mode button').forEach((b) => b.addEventListener('click', () => {
    state.rdMode = b.dataset.mode;
    try { localStorage.setItem('rc.rdMode', state.rdMode); } catch (e) { /* ignore */ }
    renderRdMode();
  }));
  function renderRdMode() {
    document.querySelectorAll('.rd-mode button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === state.rdMode)));
    $('rdNoteMode').textContent = state.rdMode === 'md' ? 'Markdown editor' : 'Rich-text editor';
  }
  renderRdMode();
  document.querySelectorAll('.raw-toggle').forEach((b) => b.addEventListener('click', () => {
    const pre = $(b.dataset.raw + 'Raw'); pre.hidden = !pre.hidden; b.textContent = pre.hidden ? 'Raw' : 'Hide raw';
  }));
  document.querySelectorAll('.copy').forEach((b) => {
    b.dataset.label = b.textContent;
    b.addEventListener('click', async () => {
      if (!state.converted) return;
      const k = b.dataset.copy; const p = k === 'rdTitle' ? 'rd' : k;
      let t = k === 'rdTitle' ? state.converted.rd.title : state.converted[k].text;
      if (k === 'rd' && state.rdMode === 'md') t = mdLinks(t);
      const ok = k === 'rd' && state.rdMode === 'plain'
        ? await copyRich(rdHtml(state.converted.rd.text), state.converted.rd.plain)
        : await copyText(t);
      if (!ok) { snack('Copy failed — use the Raw view and select it'); return; }
      b.classList.add('is-copied'); b.textContent = 'Copied ✓';
      setTimeout(() => { b.classList.remove('is-copied'); b.textContent = b.dataset.label; }, 1600);
      if (k !== 'rdTitle') { state.done.add(p); document.querySelector(`.tab[data-p="${p}"]`).classList.add('is-done'); renderProgress(); schedulePush(); }
      snack(k === 'rdTitle' ? 'Reddit title copied' : `${NAMES[p]} version copied — paste it in the app`);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.target === src || !state.converted) return;
    const i = ['1', '2', '3', '4', '5'].indexOf(e.key); if (i >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) showTab(PLATFORMS[i]);
  });

  // Theme
  $('themeBtn').addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; try { localStorage.setItem('rc.theme', t); } catch (e) { /* ignore */ }
  });

  // Settings
  const S = { waFoot: 'sWaFoot', igFoot: 'sIgFoot', igLink: 'sIgLink', igTags: 'sIgTags', liFoot: 'sLiFoot', liTags: 'sLiTags' };
  const syncField = $('sSync');
  const fill = (obj) => Object.entries(S).forEach(([k, id]) => { $(id).value = obj[k] || ''; });
  $('settingsBtn').addEventListener('click', () => { fill(settings); syncField.value = sync.code; $('settingsScrim').hidden = false; $('sWaFoot').focus(); });
  $('sCancel').addEventListener('click', () => { $('settingsScrim').hidden = true; });
  $('settingsScrim').addEventListener('click', (e) => { if (e.target === e.currentTarget) $('settingsScrim').hidden = true; });
  $('sReset').addEventListener('click', () => fill(DEFAULTS));
  $('sSave').addEventListener('click', () => {
    Object.entries(S).forEach(([k, id]) => { settings[k] = $(id).value; });
    try { localStorage.setItem('rc.settings', JSON.stringify(settings)); } catch (e) { /* ignore */ }
    $('settingsScrim').hidden = true; snack('Settings saved');
    if (state.converted) convert(true);
    setSyncCode(syncField.value.trim());
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('settingsScrim').hidden = true; });

  /* ---------------- open in Reddit ----------------
     Reddit's own post page takes the title and text from the link; the person
     adds a picture and posts or schedules it there. Its editor shows ** as typed,
     so the text goes in the rich-text style, and a blank line keeps lines apart. */
  function redditUrl(rd) {
    const link = (text) => 'https://www.reddit.com/r/YCJOfficial/submit?type=TEXT&title=' + encodeURIComponent(rd.title)
      + (text ? '&text=' + encodeURIComponent(text.replace(/\n+/g, '\n\n')) : '');
    // Styled letters take 12 characters each in a link, and very long links are refused.
    return [rd.plain, rd.plain.normalize('NFKC'), ''].map(link).find((u) => u.length <= 7500) || link('');
  }
  $('rdOpen').addEventListener('click', () => {
    if (!state.converted) return;
    if (!$('rdOpen').href.includes('&text=')) copyRich(rdHtml(state.converted.rd.text), state.converted.rd.plain);
    state.done.add('rd'); document.querySelector('.tab[data-p="rd"]').classList.add('is-done'); renderProgress(); schedulePush();
  });

  /* ---------------- Threads ----------------
     Threads' own post page takes the first post from the link. The rest of a
     chain is copied one by one, so each part has its own Copy button. */
  function thDone() { state.done.add('th'); document.querySelector('.tab[data-p="th"]').classList.add('is-done'); renderProgress(); schedulePush(); }
  // A topic changed by hand is kept for that text, also when the page converts it again.
  const topicPick = { text: null, name: '' };
  $('thTopic').innerHTML = RCTopics.names.map((n) => `<option>${n}</option>`).join('') + '<option value="">No topic</option>';
  $('thTopic').addEventListener('change', () => {
    if (!state.converted) return;
    Object.assign(topicPick, { text: src.value.trim(), name: $('thTopic').value });
    state.converted.th.topic = topicPick.name; drawAll();
  });
  function renderThreads(th) {
    if (topicPick.text === src.value.trim()) th.topic = topicPick.name;
    $('thTopic').value = th.topic;
    const many = th.parts.length > 1;
    $('thPreview').innerHTML = th.parts.map((t, i) => `<div class="th-part"><div class="th-text">${linkify(tagHtml(esc(t)))}</div>`
      + `<div class="th-part-foot"><span>${many ? `Post ${i + 1} of ${th.parts.length} · ` : ''}${thLen(t)}/${TH_MAX}</span>`
      + `<button class="btn btn-sm th-copy" data-i="${i}" type="button">${many ? `Copy post ${i + 1}` : 'Copy'}</button></div></div>`).join('');
    $('thRaw').textContent = th.text; $('thCount').textContent = ''; $('thNote').textContent = th.note;
    // Threads turns every emoji in the link into a broken character, so a post with
    // emojis is copied instead and pasted into an empty post.
    th.paste = /[\p{Extended_Pictographic}\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/u.test(th.parts[0]);
    $('thOpen').href = 'https://www.threads.com/intent/post' + (th.paste ? '' : '?text=' + encodeURIComponent(th.parts[0]));
    $('thOpen').textContent = th.paste ? 'Copy and open Threads' : 'Open in Threads';
  }
  $('thPreview').addEventListener('click', async (e) => {
    const b = e.target.closest('.th-copy'); if (!b || !state.converted) return;
    const parts = state.converted.th.parts, i = Number(b.dataset.i), label = b.textContent;
    if (label === 'Copied ✓') return;
    if (!(await copyText(parts[i]))) { snack('Copy failed — use the Raw view and select it'); return; }
    b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = label; }, 1600);
    if (i === parts.length - 1) thDone();
  });
  $('thOpen').addEventListener('click', () => {
    if (!state.converted) return;
    const th = state.converted.th;
    if (th.paste) copyText(th.parts[0]);
    if (th.parts.length === 1) thDone();
  });

  /* ---------------- post to Threads and LinkedIn ----------------
     Only on the owner's paired devices: opening the private #pair= link once
     stores a token, and without it the bar never shows. The Worker
     (worker/post.js) holds the Buffer key and posts as the page or account. */
  const POST_URL = 'https://recast-post.yourcardjourney.workers.dev';
  let pairToken = '';
  try {
    const m = location.hash.match(/^#pair=([\w-]{20,})$/);
    if (m) { localStorage.setItem('rc.pair', m[1]); history.replaceState(null, '', location.pathname); }
    pairToken = localStorage.getItem('rc.pair') || '';
  } catch (e) { /* ignore */ }
  document.body.classList.toggle('is-paired', !!pairToken);
  async function postCall(path, opts) {
    const r = await fetch(POST_URL + path, { ...opts, headers: { Authorization: 'Bearer ' + pairToken } });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error || 'It could not be posted.'), { told: true, unsure: j.unsure });
    return j;
  }
  // X is posted by hand on purpose; the Worker can also take 'x' if that changes.
  const PLACES = { th: ['threads', 'Threads'], li: ['linkedin', 'LinkedIn'] };
  // Filled by the ReCast Helper extension; the person presses Send and Post there.
  const FILLS = { wa: 'Press Send in WhatsApp.', rd: 'Press Post in Reddit.' };
  const helper = () => document.documentElement.dataset.helper;
  const all = { text: null, pic: null, busy: false, ready: null, checked: 0, rows: {} };
  const row = (p) => document.querySelector(`#allList li[data-p="${p}"]`);
  // What already went out for this exact text is remembered, so a refresh cannot post it twice.
  function posted() {
    try { const o = JSON.parse(localStorage.getItem('rc.posted')); if (o && o.text === src.value.trim()) return o.links; } catch (e) { /* ignore */ }
    return {};
  }
  function markPosted(p, text, link) {
    all.rows[p] = { kind: 'ok', text: 'Posted.', link, shut: true };
    remember(p, text, link);
  }
  function remember(p, text, link) {
    try {
      const o = JSON.parse(localStorage.getItem('rc.posted')), links = o && o.text === text ? o.links : {};
      localStorage.setItem('rc.posted', JSON.stringify({ text, links: { ...links, [p]: link || '' } }));
    } catch (e) { /* ignore */ }
  }
  function tabDone(p) {
    const t = document.querySelector(`.tab[data-p="${p}"]`);
    if (t && state.converted) { state.done.add(p); t.classList.add('is-done'); }
  }
  function setAllPic(file) {
    if (all.pic) URL.revokeObjectURL($('allPicImg').src);
    all.pic = file || null;
    $('allPicImg').hidden = $('allPicRemove').hidden = !all.pic;
    if (all.pic) $('allPicImg').src = URL.createObjectURL(all.pic); else { $('allPicImg').removeAttribute('src'); $('allPic').value = ''; }
    $('allPicText').textContent = all.pic ? 'Change picture' : 'Add picture';
  }
  const ticked = (group) => Object.keys(group).filter((p) => { const b = row(p).querySelector('input'); return b.checked && !b.disabled && !row(p).hidden; });
  function drawAll() {
    $('allBar').hidden = !pairToken || !state.converted;
    for (const p of Object.keys(PLACES)) {
      const r = all.rows[p] || {}, can = all.ready ? all.ready[PLACES[p][0]] : false;
      const box = row(p).querySelector('input'), m = row(p).querySelector('.all-msg');
      box.disabled = !!r.shut || can !== true;
      m.dataset.kind = r.kind || '';
      const topic = p === 'th' && state.converted ? state.converted.th.topic : '';
      m.textContent = r.text || (can === true ? (topic && 'Topic: ' + topic) : can || (all.failed ? 'Could not reach the posting service. Refresh the page.' : 'Checking\u2026'));
      if (r.link && /^https:\/\//.test(r.link)) { const a = document.createElement('a'); a.href = r.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'View post'; m.append(' ', a); }
    }
    for (const p of Object.keys(FILLS)) {
      const r = all.rows[p] || {}, m = row(p).querySelector('.all-msg');
      row(p).hidden = !helper();
      m.dataset.kind = r.kind || ''; m.textContent = r.text || '';
    }
    $('allPost').textContent = all.busy ? 'Posting\u2026' : 'Post';
    $('allPost').disabled = all.busy || !(ticked(PLACES).length + ticked(FILLS).length) || out.classList.contains('is-stale');
    $('allPic').disabled = $('allPicRemove').disabled = all.busy;
  }
  function refreshAll() {
    const text = state.converted ? src.value.trim() : null;
    if (!all.busy && text !== all.text) { all.text = text; all.rows = {}; setAllPic(null); Object.keys({ ...PLACES, ...FILLS }).forEach((p) => { row(p).querySelector('input').checked = !(FILLS[p] && p in posted()); }); }
    if (text) for (const [p, link] of Object.entries(posted())) if (PLACES[p]) { all.rows[p] = all.rows[p] || { kind: 'ok', text: 'Posted.', link, shut: true }; tabDone(p); }
    drawAll();
  }
  async function checkReady() {
    if (!pairToken) return;
    all.checked = Date.now();
    try { all.ready = await postCall('/ready'); all.failed = false; } catch (e) { all.failed = !all.ready; }
    drawAll();
  }
  async function sendTo(p, text, conv, pic) {
    const [to, name] = PLACES[p], body = new FormData();
    const say = (kind, t, shut) => { all.rows[p] = { kind, text: t, shut }; drawAll(); };
    body.append('to', to);
    if (p === 'th') { body.append('parts', JSON.stringify(conv.th.parts)); body.append('topic', conv.th.topic); } else body.append('text', conv.li.text);
    if (pic) body.append('picture', pic);
    say('', 'Posting\u2026', true);
    let sent;
    try { sent = await postCall('/post', { method: 'POST', body }); }
    catch (e) {
      const unsure = !e.told || !!e.unsure;
      say('err', unsure ? `No clear answer came back. Check ${name} before you post again.` : e.message, unsure);
      return;
    }
    // Buffer has it; wait for the platform to accept it.
    let st = sent;
    for (let i = 0; i < 20 && st.status !== 'sent' && st.status !== 'error'; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      try { st = await postCall('/post/' + sent.id); } catch (e) { /* keep waiting */ }
    }
    if (st.status === 'error') { say('err', `${name} refused it: ` + (st.error || 'no reason given')); return; }
    markPosted(p, text, st.link);
    if (st.status !== 'sent') all.rows[p] = { kind: '', text: `Buffer has it, but ${name} has not confirmed yet. Check it in a minute.`, shut: true };
    if (src.value.trim() === text) tabDone(p);
    drawAll(); renderProgress(); schedulePush();
  }
  $('allPost').addEventListener('click', async () => {
    const to = ticked(PLACES), fills = ticked(FILLS), text = src.value.trim(), conv = state.converted;
    if (!conv || all.busy || !(to.length + fills.length) || out.classList.contains('is-stale')) return;
    all.busy = true; drawAll();
    await Promise.all([fills.length && fillIn(fills, text, conv, all.pic), ...to.map((p) => sendTo(p, text, conv, all.pic))]);
    all.busy = false; refreshAll();
  });
  $('allList').addEventListener('change', drawAll);
  $('allPic').addEventListener('change', (e) => { if (e.target.files[0]) setAllPic(e.target.files[0]); });
  $('allPicRemove').addEventListener('click', () => setAllPic(null));
  const readPic = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: r.result }); r.onerror = no; r.readAsDataURL(f); });
  async function copyPic(f) {
    // Also on the clipboard, so Ctrl+V still works if a site refuses the picture. Clipboards take PNG only.
    const png = (async () => {
      const bmp = await createImageBitmap(f), c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      return new Promise((ok) => c.toBlob(ok, 'image/png'));
    })();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  }
  async function fillIn(fills, text, c, file) {
    const say = (kind, t) => { fills.forEach((p) => { all.rows[p] = { kind, text: t || FILLS[p] }; }); drawAll(); };
    // Helpers up to 0.1.3 always fill both.
    if (fills.length < 2 && /^0\.1\.[0-3]$/.test(helper())) { say('err', 'Reload ReCast Helper on the Chrome extensions page, then refresh this page.'); return; }
    const job = { pic: null }, url = $('rdOpen').href;
    if (file) {
      try { await copyPic(file); } catch (e) { /* the helper still has the picture */ }
      try { job.pic = await readPic(file); } catch (e) { say('err', 'The picture could not be read. Choose it again.'); return; }
    }
    if (fills.includes('wa')) job.wa = { text: c.wa.text };
    if (fills.includes('rd')) job.rd = { url, text: c.rd.plain, html: rdHtml(c.rd.text) };
    window.postMessage({ type: 'rc-fill', job }, location.origin);
    // Unticked once filled, so pressing Post again for another place does not fill it twice.
    fills.forEach((p) => { row(p).querySelector('input').checked = false; remember(p, text); if (src.value.trim() === text) tabDone(p); });
    say(''); renderProgress(); schedulePush();
  }
  document.addEventListener('rc-helper', drawAll);
  // Coming back from connecting an account in Buffer: look again.
  window.addEventListener('focus', () => { if (all.checked && Date.now() - all.checked > 15000 && !(all.ready && Object.values(PLACES).every(([to]) => all.ready[to] === true))) checkReady(); });
  checkReady();

  /* ---------------- cross-device sync ----------------
     One JSON room per sync code on a Cloudflare Worker (worker/worker.js).
     The code never leaves the device: its SHA-256 is the room name. Every
     change (typing, convert, copy, unlock, reset) is pushed after a short
     debounce; the page pulls on load, on focus and every few seconds while
     visible. The Worker keeps a revision counter so a stale device gets the
     newer document instead of overwriting it. Outputs are not synced - they
     are recomputed from the source, which is deterministic. */
  const SYNC_URL = 'https://recast-sync.yourcardjourney.workers.dev/s/';
  const sync = { code: '', key: '', rev: 0, applying: false, timer: null, poll: null, state: 'off' };
  try { sync.code = localStorage.getItem('rc.sync') || ''; } catch (e) { /* ignore */ }
  const DEVICE = /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'phone' : 'desktop';

  async function sha256(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('recast:' + s));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  function setSyncState(st, msg) {
    sync.state = st; const el = $('syncPill'); el.hidden = st === 'off'; el.dataset.state = st;
    $('syncText').textContent = msg || { ok: 'Synced', busy: 'Syncing\u2026', err: 'Offline', off: '' }[st];
  }
  function snapshot() {
    return { baseRev: sync.rev, src: src.value, locked: state.locked, converted: !!state.converted, done: [...state.done], device: DEVICE };
  }
  function schedulePush(ms) {
    if (!sync.key || sync.applying) return;
    clearTimeout(sync.timer); sync.timer = setTimeout(push, ms || 400);
  }
  async function push() {
    if (!sync.key || sync.applying) return;
    setSyncState('busy');
    try {
      const r = await fetch(SYNC_URL + sync.key, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot()) });
      const j = await r.json();
      if (r.status === 409) { apply(j); return; }
      if (!r.ok) throw new Error(j.error || r.status);
      sync.rev = j.rev; setSyncState('ok');
    } catch (e) { setSyncState('err'); }
  }
  async function pull(force) {
    if (!sync.key) return;
    try {
      const r = await fetch(SYNC_URL + sync.key, { cache: 'no-store' });
      if (r.status === 404) { if (force) push(); else setSyncState('ok'); return; }
      const j = await r.json();
      if (j.rev > sync.rev || force) apply(j); else setSyncState('ok');
    } catch (e) { setSyncState('err'); }
  }
  function apply(st) {
    sync.applying = true;
    try {
      if (st.src !== src.value) { src.value = st.src || ''; try { localStorage.setItem('rc.draft', src.value); } catch (e) { /* ignore */ } }
      updateCount();
      if (st.converted && src.value.trim()) {
        convert(true);
        (st.done || []).forEach((p) => { state.done.add(p); const t = document.querySelector(`.tab[data-p="${p}"]`); if (t) t.classList.add('is-done'); });
        renderProgress();
        if (!st.locked) setLocked(false);
      } else {
        clearOutputs();
      }
      sync.rev = st.rev || 0;
      setSyncState('ok', st.device && st.device !== DEVICE ? `Synced from ${st.device}` : 'Synced');
    } finally { sync.applying = false; }
  }
  async function setSyncCode(code) {
    const changed = code !== sync.code;
    sync.code = code; try { localStorage.setItem('rc.sync', code); } catch (e) { /* ignore */ }
    clearInterval(sync.poll); sync.poll = null;
    if (!code) { sync.key = ''; sync.rev = 0; setSyncState('off'); return; }
    if (!crypto.subtle) { setSyncState('err', 'Needs https'); return; }
    sync.key = await sha256(code);
    if (changed) sync.rev = 0;
    setSyncState('busy');
    // Joining a room: whatever is already there wins; an empty room gets this device's state.
    await pull(true);
    sync.poll = setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 8000);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
  window.addEventListener('focus', () => pull());
  $('syncPill').addEventListener('click', () => { if (sync.state === 'err') pull(); else $('settingsBtn').click(); });

  updateCount();
  setSyncCode(sync.code);
})();
