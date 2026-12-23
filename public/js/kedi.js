// Karşılama kedisi: ilk gelişte ASCII kedi patileriyle kalp yapar, kalbe tıklanınca site
// büyüyen kalbin içinden açılır. Izgara kedi-veri.js'te (npm run kedi-uret); yılbaşı döneminde
// kedi-yilbasi-veri.js gelir: şapka, MUTLU YILLAR yazısı, kar ve havai fişek. Bu dosyayı
// index.html'in başındaki kapı yükler; TakbisKedi.bitir() sayfayı her koşulda geri verir.
(() => {
  'use strict';
  const kapi = window.TakbisKedi, veri = window.TAKBIS_KEDI;
  if (!kapi || !veri || !document.documentElement.classList.contains('kedi-acik')) return;

  const ALFABE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const YOGUN = '.:-=+*xoea%8K#BMW@';
  const { sutun: SUT, satir: SAT, izgara, gozler, kalp } = veri;
  const RENKLER = Array.from({ length: 64 }, (_, i) => '#' + veri.palet.substr(i * 6, 6));
  const ZEMIN = '#05060a', DOLGU = .24;
  const yilbasi = kapi.yilbasi;
  const sade = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rast = (a, b) => a + Math.random() * (b - a);
  const kis = (v) => Math.min(1, Math.max(0, v));

  /* --- Izgara: dolu hücreler, belirme sırası (kalpten dışarı) --- */
  const kalpX = kalp.reduce((t, [, a, b]) => t + (a + b) / 2, 0) / kalp.length / SUT;
  const kalpUst = kalp[0][0] / SAT, kalpAlt = (kalp[kalp.length - 1][0] + 1) / SAT, kalpY = (kalpUst + kalpAlt) / 2;
  const kalpSol = Math.min(...kalp.map((k) => k[1])) / SUT, kalpSag = (Math.max(...kalp.map((k) => k[2])) + 1) / SUT;
  const hucre = [];
  for (let i = 0; i < izgara.length; i++) {
    const k = ALFABE.indexOf(izgara[i]);
    if (k < 0) continue;
    const s = i % SUT, r = (i - s) / SUT;
    hucre.push({ s, r, k, sira: Math.hypot((s + .5) / SUT - kalpX, (r + .5) / SAT - kalpY) + rast(0, .22) });
  }
  hucre.sort((a, b) => a.sira - b.sira);
  const gozHucre = gozler.map(([gx, gy, rx, ry]) => {
    const l = [];
    for (let r = 0; r < SAT; r++) for (let s = 0; s < SUT; s++) {
      const x = ((s + .5) / SUT - gx) / rx, y = ((r + .5) / SAT - gy) / ry;
      if (x * x + y * y < 1) l.push({ s, r, x, y, h: YOGUN[11 + ((s * 7 + r * 13) % 5)] });
    }
    return l;
  });
  const harf = (k) => YOGUN[Math.min(YOGUN.length - 1, Math.floor(Math.pow(k / 63, .62) * YOGUN.length))];

  /* --- Sahne --- */
  const kok = document.createElement('div');
  kok.id = 'kedi'; kok.tabIndex = -1;
  kok.setAttribute('role', 'dialog'); kok.setAttribute('aria-modal', 'true'); kok.setAttribute('aria-labelledby', 'kediYazi');
  if (sade) kok.classList.add('sade');
  kok.innerHTML = '<canvas aria-hidden="true"></canvas><button type="button" aria-label="Kalbe tıklayıp siteye girin"></button>'
    + `<p id="kediYazi">${yilbasi ? 'Mutlu yıllar' : 'Hoş geldiniz'}! Girmek için <span class="tikla">kalbe tıklayın</span><span class="dokun">kalbe dokunun</span>.</p>`;
  const tuval = kok.querySelector('canvas'), dugme = kok.querySelector('button');
  const c = tuval.getContext('2d');
  const kedi = document.createElement('canvas'), kc = kedi.getContext('2d');     // tüylerin son hâli
  const isik = document.createElement('canvas'), ic = isik.getContext('2d');     // kalbin karakterleri
  if (!c || !kc || !ic) return kapi.bitir();
  document.body.appendChild(kok);

  let G, Y, olcek, boy, kx, ky, hw, hh, cizilen = 0;
  const yazi = (x, h) => { x.font = `700 ${(h * 1.12).toFixed(2)}px ui-monospace,"Cascadia Mono",Consolas,"SF Mono","Liberation Mono",Menlo,monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; };
  const bas = (x, h, s, r) => x.fillText(h, (s + .5) * hw, (r + .54) * hh);

  /* --- Yılbaşı pankartı: 5×7 nokta harfler, her nokta iki karakter --- */
  const HARF = {
    M: '10001110111010110101100011000110001', U: '10001100011000110001100011000101110', T: '11111001000010000100001000010000100',
    L: '10000100001000010000100001000011111', Y: '10001100010101000100001000010000100', I: '11111001000010000100001000010011111',
    A: '01110100011000111111100011000110001', R: '11110100011000111110101001001010001',
    0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111',
    3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
    6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110',
    9: '01110100011000101111000010001001100',
  };
  let pankart = [], pankartY = 0;
  function pankartKur(w, h) {
    const yil = String(kapi.yil), dar = w < 600 && h > w;
    const satirlar = dar ? [['MUTLU YILLAR', 1], [yil, 1.7]] : [['MUTLU YILLAR ' + yil, 1]];
    const en = Math.min(w * .9, h * .98);
    pankart = []; let y = 0;
    for (const [metin, kat] of satirlar) {
      const nokta = []; let x = 0;
      for (const h1 of metin) {
        if (h1 === ' ') { x += 3; continue; }
        [...HARF[h1]].forEach((v, i) => { if (v === '1') nokta.push([x + i % 5, Math.floor(i / 5), /\d/.test(h1)]); });
        x += 6;
      }
      const sutun = x - 1, gen = dar ? en / 69 * kat : en / sutun, yuk = gen * .84;     // nokta: 2 karakter eninde, 1 karakter boyunda
      for (const [nx, ny, rakam] of nokta) for (const yari of [0, 1]) {
        pankart.push({ x: (w / 2 + (nx + yari / 2 + .25 - sutun / 2) * gen) * olcek, y: (y + (ny + .5) * yuk) * olcek, g: gen / 2 * olcek, h: yuk * olcek, rakam, i: nx * 2 + yari + ny });
      }
      y += 7 * yuk + (dar ? 12 : 0);
    }
    return Math.round(y + (dar ? 10 : 20));
  }
  function pankartCiz(t) {
    if (!pankart.length) return;
    c.save(); c.translate(0, pankartY); c.textAlign = 'center'; c.textBaseline = 'middle';
    let boyut = 0;
    for (const p of pankart) {
      const gor = kis((t - .5) * 2.4 - p.i / 90); if (!gor) continue;
      if (boyut !== p.h) { boyut = p.h; c.font = `700 ${(p.h * 1.15).toFixed(2)}px ui-monospace,"Cascadia Mono",Consolas,"SF Mono","Liberation Mono",Menlo,monospace`; }
      const dalga = sade ? .35 : Math.pow(.5 + .5 * Math.sin(p.i * .11 - t * 2.6), 6);     // yazı boyunca kayan parıltı
      const renk = p.rakam ? `hsl(342 100% ${68 + dalga * 24}%)` : `hsl(${43 + dalga * 6} 100% ${60 + dalga * 32}%)`;
      c.fillStyle = renk;
      c.globalAlpha = gor * .55; c.fillRect(p.x - p.g / 2 - .3, p.y - p.h / 2 - .3, p.g + .6, p.h + .6);
      c.globalAlpha = gor; c.fillText('#%8&@'[(p.i * 7 + (sade ? 0 : Math.floor(t * 3 + p.i))) % 5], p.x, p.y + p.h * .04);
    }
    c.restore();
  }

  function boyutla() {
    olcek = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = innerWidth, h = innerHeight;
    G = tuval.width = Math.round(w * olcek); Y = tuval.height = Math.round(h * olcek);
    // Dar ekranda gövde iki yandan biraz taşar: yüz ve patiler büyük kalsın
    let ust = yilbasi ? pankartKur(w, h) : 0;
    if (ust && h - 84 - ust < 200) { ust = 0; pankart = []; }     // basık pencerede yer kediye kalır
    const b = Math.max(120, Math.min(w * (w < 600 ? 1.03 : .92), h - 84 - ust));
    boy = Math.round(b * olcek);
    kx = Math.round((G - boy) / 2);
    const bas0 = Math.max(yilbasi ? 16 : 8, (h - 64 - b - ust) / 2);
    pankartY = bas0 * olcek;
    ky = Math.round((bas0 + ust) * olcek);
    kedi.width = kedi.height = isik.width = isik.height = boy;
    hw = boy / SUT; hh = boy / SAT;
    yazi(kc, hh); yazi(ic, hh);
    const son = cizilen; cizilen = 0; tuyCiz(son);
    // Kalbi patiler çizer: aradaki koyu boşluk pembe ışır, parmaklar ve V krem kalıp ışığı hafifçe alır
    for (const [r, a, z] of kalp) for (let s = a; s <= z; s++) {
      const k = ALFABE.indexOf(izgara[r * SUT + s]), koyu = 1 - kis((k - 6) / 26), kenar = kis(Math.min(s - a, z - s) / 6 + .2);
      const u = kis(1 - Math.hypot(((s + .5) / SUT - kalpX) / .19, ((r + .5) / SAT - kalpY) / .16));
      const renk = `hsl(${338 + u * 8} 100% ${Math.round(66 + u * 12)}%)`, a1 = kenar * (.14 + .86 * koyu);
      zemin(ic, renk, s, r, a1 * .55); ic.fillStyle = renk; ic.globalAlpha = a1;
      bas(ic, koyu > .4 ? 'aeo8%#&@'[(s * 5 + r * 11) % 8] : harf(k), s, r); ic.globalAlpha = 1;
    }
    const p = 1 / olcek, pay = 10;
    dugme.style.left = (kx + kalpSol * boy) * p - pay + 'px';
    dugme.style.top = (ky + kalpUst * boy) * p - pay + 'px';
    dugme.style.width = (kalpSag - kalpSol) * boy * p + 2 * pay + 'px';
    dugme.style.height = (kalpAlt - kalpUst) * boy * p + 2 * pay + 'px';
  }
  // Karakterin arkasına kendi renginden soluk bir zemin: küçük ekranda da tüy dolu ve parlak görünür
  const zemin = (x, renk, s, r, a) => { x.globalAlpha = a; x.fillStyle = renk; x.fillRect(s * hw - .3, r * hh - .3, hw + .6, hh + .6); x.globalAlpha = 1; };
  function tuyCiz(hedef) {
    for (; cizilen < hedef; cizilen++) { const e = hucre[cizilen]; zemin(kc, RENKLER[e.k], e.s, e.r, DOLGU); kc.fillStyle = RENKLER[e.k]; bas(kc, harf(e.k), e.s, e.r); }
  }
  // Işıldama: birkaç tüy karakteri değişip hafifçe parlar, sonra yerine oturur
  let parlayan = [];
  function hucreYaz(e, h, renk) {
    kc.clearRect(e.s * hw, e.r * hh, hw, hh);
    zemin(kc, RENKLER[e.k], e.s, e.r, DOLGU); kc.fillStyle = renk; bas(kc, h, e.s, e.r);
  }
  function isilda() {
    for (const e of parlayan) hucreYaz(e, harf(e.k), RENKLER[e.k]);
    parlayan = Array.from({ length: 70 }, () => hucre[Math.floor(rast(0, hucre.length))]);
    for (const e of parlayan) hucreYaz(e, YOGUN[Math.floor(rast(3, 17))], RENKLER[Math.min(63, e.k + 14)]);
  }

  /* --- Kalp şekli ve süzülen kalpler --- */
  function kalpYolu(x, y, b) {
    c.beginPath();
    c.moveTo(x, y + b * .92);
    c.bezierCurveTo(x - b * .35, y + b * .6, x - b, y + b * .18, x - b, y - b * .32);
    c.bezierCurveTo(x - b, y - b * .98, x - b * .22, y - b * 1.06, x, y - b * .42);
    c.bezierCurveTo(x + b * .22, y - b * 1.06, x + b, y - b * .98, x + b, y - b * .32);
    c.bezierCurveTo(x + b, y + b * .18, x + b * .35, y + b * .6, x, y + b * .92);
    c.closePath();
  }
  const PEMBE = ['#ff5c93', '#ff8fb5', '#ffd3e2', '#7fe3f0', '#ffffff'];
  const suzulen = Array.from({ length: yilbasi ? 10 : 26 }, (_, i) => ({ x: Math.random(), y: Math.random(), b: rast(2.2, 5.5), hiz: rast(.012, .034), faz: rast(0, 6.3), renk: PEMBE[i % PEMBE.length] }));
  let sacilan = [];
  function kalpciklar(dt, t) {
    for (const p of suzulen) {
      p.y -= p.hiz * dt; if (p.y < -.03) { p.y = 1.03; p.x = Math.random(); }
      c.globalAlpha = .35 + .45 * (.5 + .5 * Math.sin(t * 1.7 + p.faz)); c.fillStyle = p.renk;
      kalpYolu((p.x + Math.sin(t * .6 + p.faz) * .012) * G, p.y * Y, p.b * olcek); c.fill();
    }
    sacilan = sacilan.filter((p) => (p.omur -= dt) > 0);
    for (const p of sacilan) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * olcek * dt; p.vx *= 1 - 1.2 * dt;
      c.globalAlpha = kis(p.omur * 2.2); c.fillStyle = p.renk; kalpYolu(p.x, p.y, p.b); c.fill();
    }
    c.globalAlpha = 1;
  }

  /* --- Yılbaşı: kar ve havai fişek (karakterlerle) --- */
  const kar = Array.from({ length: yilbasi ? 110 : 0 }, () => { const u = Math.random(); return { x: Math.random(), y: Math.random(), u, h: u > .8 ? '*' : (u > .45 ? '+' : '.'), hiz: .035 + u * .075, faz: rast(0, 6.3) }; });
  function karCiz(dt, t) {
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const b of [0, 1]) {
      c.font = `700 ${(b ? 19 : 12) * olcek}px ui-monospace,Consolas,Menlo,monospace`;
      for (const p of kar) {
        if ((p.u > .45 ? 1 : 0) !== b) continue;
        p.y += p.hiz * dt; if (p.y > 1.03) { p.y = -.03; p.x = Math.random(); }
        c.globalAlpha = .3 + p.u * .55; c.fillStyle = p.u > .7 ? '#fff' : '#bfe3ff';
        c.fillText(p.h, (p.x + Math.sin(t * .8 + p.faz) * .012) * G, p.y * Y);
      }
    }
    c.globalAlpha = 1;
  }
  const FISEK = ['#ffd166', '#ff5c93', '#7fe3f0', '#b9f27c', '#ffffff'];
  let kivilcim = [], siradaki = 1.7;
  function fisekPatlat(x, y, guc) {
    const r1 = FISEK[Math.floor(rast(0, 5))], r2 = FISEK[Math.floor(rast(0, 5))], n = 66;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 6 + (i % 3) * .1, h = guc * [1, .68, .36][i % 3] * rast(.92, 1.05), o = rast(1.1, 1.7);
      kivilcim.push({ x, y, vx: Math.cos(a) * h, vy: Math.sin(a) * h, omur: o, tam: o, renk: i % 3 === 1 ? r2 : r1, h: '*+*'[i % 3] });
    }
  }
  function fisekYeri() {
    // Kedinin ve yazının üstüne değil, boş kalan yanlara (telefonda üst ve alta)
    const yan = (G - boy) / 2;
    if (yan > 90 * olcek) return [Math.random() < .5 ? rast(.2, .75) * yan : G - rast(.2, .75) * yan, rast(.16, .62) * Y];
    return [rast(.12, .88) * G, Math.random() < .5 ? rast(.03, .12) * Y : Math.min(.86 * Y, ky + boy + rast(.02, .1) * Y)];
  }
  function fisekCiz(dt, t) {
    if (t > siradaki && !cikis) { siradaki = t + rast(.7, 1.7); fisekPatlat(...fisekYeri(), Math.min(G, Y) * rast(.26, .4)); }
    kivilcim = kivilcim.filter((p) => (p.omur -= dt) > 0);
    c.font = `700 ${17 * olcek}px ui-monospace,Consolas,Menlo,monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of kivilcim) {
      const s = Math.exp(-2.1 * dt); p.vx *= s; p.vy = p.vy * s + 70 * olcek * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.omur / p.tam; c.fillStyle = p.renk;
      c.globalAlpha = kis(u * 1.8) * .35; c.fillText('.', p.x - p.vx * .05, p.y - p.vy * .05);
      c.globalAlpha = kis(u * 1.8); c.fillText(u < .35 ? '.' : p.h, p.x, p.y);
    }
    c.globalAlpha = 1;
  }

  /* --- Gözler: bakış imleci izler, ara sıra kırpar, girişte gülümser --- */
  const bak = { x: 0, y: 0, hx: 0, hy: 0 };
  let kirpma = 2.2, mutlu = 0;
  function gozCiz(t, dt) {
    bak.x += (bak.hx - bak.x) * Math.min(1, dt * 7); bak.y += (bak.hy - bak.y) * Math.min(1, dt * 7);
    if (t > kirpma + .26) kirpma = t + (Math.random() < .25 ? .12 : rast(2.4, 5.2));
    const f = (t - kirpma) / .26, kapak = mutlu ? 1 : (f > 0 && f < 1 ? Math.sin(f * Math.PI) : 0);
    c.save(); c.translate(kx, ky); yazi(c, hh);
    gozHucre.forEach((liste, g) => {
      const [gx, gy, rx, ry] = gozler[g];
      if (kapak < .95) {
        const px = gx + rx * (.2 + bak.x * .3), py = gy - ry * (.38 - bak.y * .3);
        c.fillStyle = '#fff';
        for (const e of liste) {
          const a = (e.s + .5) / SUT, b = (e.r + .5) / SAT;
          const buyuk = Math.hypot((a - px) / .0185, (b - py) / .0165) < 1;
          const ufak = Math.hypot((a - px + .044) / .0085, (b - py - .046) / .008) < 1;
          if (buyuk || ufak) { c.globalAlpha = ufak ? .55 : 1; bas(c, '@', e.s, e.r); }
        }
        c.globalAlpha = 1;
      }
      if (kapak > .02) for (const e of liste) {
        // Mutlu göz: aşağı bakan yay (^ ^); kırpmada düz çizgi
        const cizgi = mutlu ? -.28 + e.x * e.x * .75 : .25 + e.x * e.x * -.12;
        const kapali = e.y < -1 + (cizgi + 1) * kapak || e.y > 1 - (1 - cizgi) * kapak;
        if (kapali && !(kapak > .6 && Math.abs(e.y - cizgi) < .13 && Math.abs(e.x) < .86)) {
          const renk = RENKLER[46 + ((e.s + e.r) % 5)];
          zemin(c, renk, e.s, e.r, DOLGU); c.fillStyle = renk; bas(c, e.h, e.s, e.r);
        }
      }
    });
    c.restore();
  }

  /* --- Bıyıklar: yanaktan siyaha taşan, uçları hafifçe oynayan karakter dizileri --- */
  const BIYIK = [[.285, .335, -.06, .285, 0], [.27, .365, -.085, .375, 1.4], [.275, .395, -.05, .465, 2.6]];   // kök x, y → uç x, y, faz
  function biyikCiz(t) {
    c.save(); c.translate(kx, ky); c.font = `700 ${(hh * 1.5).toFixed(2)}px ui-monospace,Consolas,Menlo,monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
    const gor = kis((t - .9) / .5), adim = hw * .82 / boy;
    for (const yon of [1, -1]) for (const [ax, ay, bx, by, faz] of BIYIK) {
      const uz = Math.hypot(bx - ax, by - ay), n = Math.ceil(uz / adim), oyna = sade ? 0 : Math.sin(t * 1.9 + faz) * .009;
      const nokta = (u) => { const x = ax + (bx - ax) * u, y = ay + (by - ay) * u - Math.sin(u * Math.PI) * .018 + oyna * u * u; return [(yon > 0 ? x : 1.03 - x) * boy, y * boy]; };
      for (let i = 0; i < n * gor; i++) {
        const [x, y] = nokta(i / n), [x2, y2] = nokta((i + 1) / n);
        c.save(); c.translate(x, y); c.rotate(Math.atan((y2 - y) / (x2 - x)));
        c.fillStyle = 'rgba(48,24,52,.75)'; c.fillText('-', 0, hh * .2); c.fillStyle = '#fff'; c.fillText('-', 0, 0); c.restore();
      }
    }
    c.restore();
  }

  /* --- Kare --- */
  let basla = 0, onceki = 0, cikis = 0, durtme = -9, isiklama = 0, ustunde = false, bitti = false, atis = 0;
  // Karede hata olursa site kapalı kalmasın: kedi çekilir
  function kare(ms) { try { kareCiz(ms); } catch (e) { kapat(); } }
  function kareCiz(ms) {
    if (bitti) return;
    if (!basla) basla = onceki = ms;
    const t = (ms - basla) / 1000, dt = Math.min(.05, (ms - onceki) / 1000); onceki = ms;
    if (cizilen < hucre.length) tuyCiz(Math.min(hucre.length, Math.ceil(hucre.length * Math.pow(kis(t / 1.25), 1.4))));
    else { kok.classList.add('hazir'); if (t - isiklama > .11) { isiklama = t; isilda(); } }

    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.fillStyle = ZEMIN; c.fillRect(0, 0, G, Y);
    const X = kx + kalpX * boy, Z = ky + kalpY * boy;
    // Kalp atışı: çift vuruş; imleç üstündeyken hızlanır
    atis = (atis + dt * (ustunde ? 1.75 : 1.05)) % 1;
    const vur = Math.exp(-((atis - .14) ** 2) / .006) + .7 * Math.exp(-((atis - .4) ** 2) / .011);
    const it = Math.exp(-((t - durtme - .12) ** 2) / .008);
    const guc = kis((t - .35) / .7), v = Math.min(1.3, vur + it * 1.3);
    const isikY = c.createRadialGradient(X, Z, 0, X, Z, boy * (.3 + .05 * v));
    isikY.addColorStop(0, `rgba(255,70,130,${(.05 + .24 * v) * guc})`); isikY.addColorStop(1, 'rgba(255,70,130,0)');

    if (yilbasi && !cikis) fisekCiz(dt, t);
    c.drawImage(kedi, kx, ky);
    gozCiz(t, dt); biyikCiz(t);
    c.globalCompositeOperation = 'lighter'; c.fillStyle = isikY; c.fillRect(X - boy * .4, Z - boy * .4, boy * .8, boy * .8);
    c.globalCompositeOperation = 'source-over';
    const patla = cikis ? kis((t - cikis) / .3) : 0;
    const b = 1 + .035 * v + (ustunde ? .015 : 0) + patla * .16;
    c.globalAlpha = guc * Math.min(1, .36 + .64 * v + (ustunde ? .25 : 0) + patla);
    c.save(); c.translate(X, Z); c.scale(b, b); c.drawImage(isik, -kalpX * boy, -kalpY * boy); c.restore();
    c.globalAlpha = 1;
    kalpciklar(dt, t);
    if (yilbasi) { karCiz(dt, t); pankartCiz(t); if (cikis) fisekCiz(dt, t); }

    if (cikis) {
      const u = kis((t - cikis - (yilbasi ? .75 : .34)) / .85);
      if (u > 0) {
        const enUzak = Math.max(Math.hypot(X, Z), Math.hypot(G - X, Z), Math.hypot(X, Y - Z), Math.hypot(G - X, Y - Z));
        const cap = Math.pow(u, 2.4) * enUzak * 2.3 + boy * .02;
        c.lineWidth = 9 * olcek * (1 - u * .4); c.strokeStyle = '#ff6d9f';
        c.shadowColor = '#ff4f8c'; c.shadowBlur = 26 * olcek; kalpYolu(X, Z, cap); c.stroke(); c.shadowBlur = 0;
        c.globalCompositeOperation = 'destination-out'; kalpYolu(X, Z, cap); c.fill();
        c.globalCompositeOperation = 'source-over';
        if (!kok.classList.contains('aciliyor')) { kok.classList.add('aciliyor'); kapi.goster(); }
      }
      if (u >= 1) return kapat();
    }
    requestAnimationFrame(kare);
  }
  function sadeCiz() {
    tuyCiz(hucre.length); c.fillStyle = ZEMIN; c.fillRect(0, 0, G, Y); c.drawImage(kedi, kx, ky);
    kirpma = 9; gozCiz(0, 0); biyikCiz(9);
    c.drawImage(isik, kx, ky);
    if (yilbasi) { karCiz(0, 0); pankartCiz(9); }
    kok.classList.add('hazir');
  }

  /* --- Giriş --- */
  function gir() {
    if (cikis || bitti) return;
    kapi.gorundu(); setTimeout(kapat, 3500);     // çıkış yalnız kare döngüsüne bağlı kalmasın
    if (sade) { cikis = 1; kok.classList.add('aciliyor'); kapi.goster(); setTimeout(kapat, 220); return; }
    cikis = Math.max(.01, (onceki - basla) / 1000); mutlu = 1;
    if (cizilen < hucre.length) tuyCiz(hucre.length);
    const X = kx + kalpX * boy, Z = ky + kalpY * boy;
    sacilan = Array.from({ length: 64 }, (_, i) => {
      const a = rast(0, Math.PI * 2), h = rast(.25, 1.05) * boy;
      return { x: X, y: Z, vx: Math.cos(a) * h, vy: Math.sin(a) * h - boy * .35, b: rast(3, 11) * olcek, omur: rast(.7, 1.3), renk: PEMBE[i % PEMBE.length] };
    });
    if (yilbasi) for (const [x, y] of [[.14, .3], [.86, .26], [.3, .14], [.7, .16], [.1, .68], [.9, .64]]) fisekPatlat(x * G, y * Y, Math.min(G, Y) * rast(.3, .46));
  }
  function kapat() {
    if (bitti) return;
    bitti = true;
    removeEventListener('resize', yenile); removeEventListener('storage', baskaSekme); document.removeEventListener('keydown', tus, true); document.removeEventListener('visibilitychange', gorunurluk);
    kok.remove(); kapi.bitir();
  }
  function yenile() { boyutla(); if (sade) sadeCiz(); }
  function tus(e) {
    if (['Enter', ' ', 'Escape'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); gir(); }
  }
  // Çıkış sırasında sekme arka plana alınırsa kareler durur: site kapalı kalmasın
  function gorunurluk() { if (document.hidden && cikis) kapat(); }

  // Başka sekmede geçildiyse burada da kalkar: birden çok açık sekmede tek tek çıkmasın
  function baskaSekme(e) { if (e.key === 'takbis_kedi' && e.newValue && !cikis) kapat(); }
  addEventListener('storage', baskaSekme);
  dugme.addEventListener('click', gir);
  dugme.addEventListener('pointerenter', () => { ustunde = true; });
  dugme.addEventListener('pointerleave', () => { ustunde = false; });
  kok.addEventListener('click', (e) => { if (e.target !== dugme) durtme = (onceki - basla) / 1000; });
  kok.addEventListener('pointermove', (e) => {
    bak.hx = kis(e.clientX / innerWidth) * 2 - 1; bak.hy = kis(e.clientY / innerHeight) * 2 - 1;
  });
  addEventListener('resize', yenile);
  document.addEventListener('keydown', tus, true);
  document.addEventListener('visibilitychange', gorunurluk);
  boyutla();
  kapi.basladi();
  kok.focus({ preventScroll: true });
  if (sade) sadeCiz(); else requestAnimationFrame(kare);
})();
