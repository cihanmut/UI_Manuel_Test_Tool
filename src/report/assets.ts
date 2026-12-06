// rapor.html'e satır içi gömülen CSS ve sayfa betiği. Betik TS'den dönüştürülmez (düz ES2020), böylece
// tsx'in eklediği `__name` çağrıları rapora girmez. Dış kaynak (CDN, yazı tipi, @import) yoktur.

export const REPORT_CSS = `
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;font:14px/1.45 "Segoe UI",-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#1d232b;background:#f3f5f8}
header.ust{background:#1d2b3a;color:#fff;padding:16px 24px}
header.ust h1{margin:0 0 4px;font-size:20px}
header.ust p{margin:0;color:#c9d3de}
main{padding:16px 24px 48px;max-width:1400px}
h2{font-size:17px;margin:28px 0 10px}
.ozet{display:flex;flex-wrap:wrap;gap:10px}
.ozet div{background:#fff;border:1px solid #dde3ea;border-radius:6px;padding:8px 14px;min-width:110px}
.ozet b{display:block;font-size:20px}
.ozet span{color:#5b6775;font-size:12px}
table{border-collapse:collapse;background:#fff}
table.matris th,table.matris td{border:1px solid #dde3ea;padding:6px 8px;text-align:left;vertical-align:top}
table.matris th{background:#eef2f6;font-weight:600}
table.matris td.adres{max-width:420px;word-break:break-all}
.rozet{display:inline-block;margin:2px 4px 2px 0;padding:1px 8px;border-radius:10px;font-size:12px;text-decoration:none;color:#fff;background:#3c8d4f}
.rozet.onem-kritik{background:#c62828}.rozet.onem-orta{background:#d9822b}.rozet.onem-bilgi{background:#2f6fb5}.rozet.hata{background:#5a1a1a}
.filtreler{position:sticky;top:0;z-index:5;background:#f3f5f8;padding:10px 0;border-bottom:1px solid #dde3ea;display:flex;flex-wrap:wrap;gap:14px;align-items:center}
.filtreler label{cursor:pointer}
#gorunen-sayi{color:#5b6775}
section.birim{background:#fff;border:1px solid #dde3ea;border-radius:6px;margin:14px 0;padding:12px 16px}
section.birim h3{margin:0 0 4px;font-size:15px;word-break:break-all}
.meta{margin:0 0 8px;color:#5b6775;font-size:12px}
.birim-hata{background:#fdecea;border:1px solid #f5c2bd;color:#8a1c12;padding:6px 10px;border-radius:4px}
.bos{color:#3c8d4f;margin:4px 0}
article.bulgu{border-top:1px solid #eef2f6;padding:10px 0}
article.bulgu header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.onem,.durum{font-size:11px;font-weight:700;text-transform:uppercase;padding:1px 6px;border-radius:3px;color:#fff}
.onem-kritik{background:#c62828}.onem-orta{background:#d9822b}.onem-bilgi{background:#2f6fb5}
.durum{background:#6b7785}.durum-yeni{background:#7b1fa2}.durum-gizlenen{background:#9aa5b1}
.gizleme{margin:4px 0;font-size:12px;color:#5b6775}
.gizleme.suresi-doldu{color:#8a5a00}
header.ust p#karsilastirma{margin-top:2px;font-size:12px}
.mesaj{margin:6px 0;font-weight:600}
code{font:12px/1.4 Consolas,Menlo,monospace;background:#eef2f6;padding:1px 4px;border-radius:3px;word-break:break-all}
table.ayrinti td{border:1px solid #eef2f6;padding:2px 8px;font-size:12px;vertical-align:top;word-break:break-all}
table.ayrinti td:first-child{color:#5b6775;white-space:nowrap}
.gorsel img{display:block;max-width:100%;max-height:420px;margin:8px 0;border:1px solid #dde3ea}
footer.islem{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px}
footer.islem button{font:inherit;font-size:12px;padding:3px 10px;border:1px solid #b9c3ce;border-radius:4px;background:#fff;cursor:pointer}
footer.islem button:hover{background:#eef2f6}
.bildirim{font-size:12px;color:#3c8d4f}
.bildirim.basarisiz{color:#c62828}
textarea.elle{width:100%;height:9em;font:12px/1.4 Consolas,Menlo,monospace}
`;

export const REPORT_SCRIPT = `
(function () {
  'use strict';
  var severityBoxes = document.querySelectorAll('[data-filtre-onem]');
  var onlyNew = document.getElementById('sadece-yeniler');
  var showSuppressed = document.getElementById('gizlenenleri-goster');
  var counter = document.getElementById('gorunen-sayi');

  function applyFilters() {
    var open = {};
    severityBoxes.forEach(function (box) { open[box.getAttribute('data-filtre-onem')] = box.checked; });
    var total = 0;
    document.querySelectorAll('section.birim').forEach(function (section) {
      var cards = section.querySelectorAll('article.bulgu');
      var shown = 0;
      cards.forEach(function (card) {
        var status = card.getAttribute('data-durum');
        var visible = open[card.getAttribute('data-onem')] === true &&
          (!onlyNew.checked || status === 'yeni') &&
          (showSuppressed.checked || status !== 'gizlenen');
        card.hidden = !visible;
        if (visible) shown++;
      });
      total += shown;
      section.hidden = cards.length > 0 && shown === 0 && section.getAttribute('data-hata') !== '1';
    });
    counter.textContent = total + ' bulgu gösteriliyor';
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function copy(text, button) {
    var footer = button.parentNode;
    var note = footer.querySelector('.bildirim');
    var manual = footer.parentNode.querySelector('textarea.elle');
    function done() {
      note.className = 'bildirim';
      note.textContent = 'Kopyalandı';
      manual.hidden = true;
      setTimeout(function () { if (note.textContent === 'Kopyalandı') note.textContent = ''; }, 2000);
    }
    function failed() {
      note.className = 'bildirim basarisiz';
      note.textContent = 'Kopyalanamadı, metni elle seçin';
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
    }
    function fallback() {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '0';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(area);
        if (ok) done(); else failed();
      } catch (e) {
        failed();
      }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('button[data-kopyala], button[data-gizle]') : null;
    if (!button) return;
    if (button.hasAttribute('data-kopyala')) copy(button.getAttribute('data-kopyala'), button);
    else copy(button.getAttribute('data-gizle') + ' | ' + today() + ' | <gerekçe yazın>', button);
  });
  severityBoxes.forEach(function (box) { box.addEventListener('change', applyFilters); });
  onlyNew.addEventListener('change', applyFilters);
  showSuppressed.addEventListener('change', applyFilters);
  applyFilters();
})();
`;
