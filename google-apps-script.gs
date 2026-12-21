/**
 * Приймач заявок з сайту Mary Mar Cake → Google Таблиця + лист покупцю з техкартами + сповіщення продавцю.
 *
 * Куди вставляти: Google Таблиця → Розширення → Apps Script → замініть увесь код цим.
 * Покрокова інструкція — README.md, розділ «Заявки в Google Таблицю».
 *
 * Листи надходять на пошту власника таблиці (акаунт, у якому опубліковано скрипт).
 * Щоб надсилати на іншу адресу, впишіть її в NOTIFY_EMAIL, наприклад 'name@gmail.com'.
 */
var NOTIFY_EMAIL = '';

// Папка «Товар» на Google Диску з PDF. Файл має називатися «Техкарта <назва>.pdf».
var PDF_FOLDER_ID = '1mF6KVHLYA1YvhqXzuJHk3YeUMlgMF-Wx';

// Ключ — data-buy кнопки в index.html, значення — назва смаку.
var PRODUCTS = {
  'vyshnia-shokolad': 'Вишня-шоколад',
  'fistashka-malyna': 'Фісташка-малина',
  'kava-glyase': 'Кава гляссе',
  'chornychnyi': 'Чорничний',
  'lymonnyi': 'Лимонний',
  'funduchnyi-tropik': 'Фундучний тропік'
};
// Промокоди: код великими літерами → знижка у відсотках.
var PROMO_CODES = {
  'SKIDKA': 10,
  'TEST': 100
};

var PACK_ID = 'vsi'; // пакет: надсилаємо всі смаки з PRODUCTS

var SHEETS = {
  order: { name: 'Замовлення', head: ['Дата', 'Email', 'Техкарти', 'Сума, грн', 'Сторінка', 'Лист покупцю', 'Промокод'] },
  subscribe: { name: 'Підписка', head: ['Дата', 'Email', 'Сторінка'] }
};

// Перший запуск: оберіть цю функцію вгорі редактора й натисніть «Запустити»,
// щоб Google попросив дозволи (доступ до таблиці, файлів на Диску й надсилання листів).
function setup() {
  getSheet(SHEETS.order);
  getSheet(SHEETS.subscribe);
  var files = pdfFiles();
  Object.keys(PRODUCTS).forEach(function (id) {
    if (!files[pdfName(PRODUCTS[id])]) throw new Error('У папці «Товар» немає файлу: ' + pdfName(PRODUCTS[id]));
  });
  MailApp.getRemainingDailyQuota(); // без дозволу на листи тут буде помилка, а не тиша
  notify('Mary Mar Cake: сповіщення налаштовано', 'Сюди приходитимуть нові замовлення й підписки з сайту.');
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    // Перевірка промокоду з вікна покупки: нічого не записує.
    if (data.type === 'promo') {
      var percent = promoPercent(data.promo);
      return reply({ ok: true, valid: percent > 0, percent: percent });
    }

    var conf = SHEETS[data.type];
    if (!conf) return reply({ ok: false, error: 'unknown type' });

    // Пастка для спам-ботів: це поле на сайті приховане, людина його не заповнює.
    if (data.website) return reply({ ok: true });

    var email = clean(data.email, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return reply({ ok: false, error: 'bad email' });

    var now = new Date();
    var page = clean(data.page, 300);

    if (data.type === 'order') {
      var items = clean(data.items, 1000);
      // data.total — сума без знижки. Знижку рахує скрипт, а не браузер.
      var promo = normPromo(data.promo);
      var discount = promoPercent(promo);
      if (promo && !discount) return reply({ ok: false, error: 'bad promo' });
      var total = Math.round((Number(data.total) || 0) * (100 - discount) / 100);
      var promoText = promo ? promo + ' (−' + discount + '%)' : '';
      // Спершу зберігаємо замовлення: навіть якщо лист не піде, воно не загубиться.
      var row = saveRow(conf, [now, email, items, total, page, 'Надсилається…', promoText]);
      var status = 'Надіслано';
      try {
        sendCards(email, data.ids || idsFromNames(items));
      } catch (err) {
        status = 'ПОМИЛКА: ' + (err.message || err);
      }
      // Лист уже міг піти: збій запису статусу не має показати покупцю помилку й спонукати до повтору.
      try {
        getSheet(conf).getRange(row, conf.head.indexOf('Лист покупцю') + 1).setValue(status);
      } catch (err) {
        console.error('Статус листа не записано: ' + err);
      }
      notify((status === 'Надіслано' ? '' : 'ЛИСТ НЕ НАДІСЛАНО! ') + 'Нове замовлення: ' + total + ' грн',
        'Лист покупцю: ' + status + '\nEmail покупця: ' + email + '\nТехкарти: ' + items + '\nСума: ' + total + ' грн' + (promoText ? '\nПромокод: ' + promoText : '') + '\nСторінка: ' + page +
        '\n\nУсі заявки: ' + SpreadsheetApp.getActive().getUrl());
      return reply({ ok: true, sent: status === 'Надіслано', total: total });
    } else {
      saveRow(conf, [now, email, page]);
      notify('Нова підписка на рецепти',
        'Email: ' + email + '\nСторінка: ' + page + '\n\nУсі підписники: ' + SpreadsheetApp.getActive().getUrl());
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function normPromo(v) { return String(v == null ? '' : v).trim().toUpperCase().slice(0, 40); }

// Знижка за промокодом у відсотках; 0 — такого коду немає.
function promoPercent(v) {
  var code = normPromo(v);
  return Object.prototype.hasOwnProperty.call(PROMO_CODES, code) ? PROMO_CODES[code] : 0;
}

// Додає рядок і повертає його номер. Блокування — щоб одночасні заявки не переплуталися.
function saveRow(conf, values) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = getSheet(conf);
    sheet.appendRow(values);
    SpreadsheetApp.flush();
    return sheet.getLastRow();
  } finally {
    lock.releaseLock();
  }
}

// Стара версія сайту надсилає лише назви через кому, без кодів.
function idsFromNames(items) {
  return items.split(', ').map(function (name) {
    if (name === 'Пакет усіх техкарт') return PACK_ID;
    var id = Object.keys(PRODUCTS).filter(function (key) { return PRODUCTS[key] === name; })[0];
    return id || name;
  });
}

// Лист покупцю з куплених техкарт у PDF.
function sendCards(email, ids) {
  if (!Array.isArray(ids) || !ids.length) throw new Error('сайт не передав список техкарт');
  if (ids.indexOf(PACK_ID) !== -1) ids = Object.keys(PRODUCTS);
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });

  var names = ids.map(function (id) {
    if (!Object.prototype.hasOwnProperty.call(PRODUCTS, id)) throw new Error('невідома техкарта: ' + clean(id, 50));
    return PRODUCTS[id];
  });
  var files = pdfFiles();
  var attachments = names.map(function (name) {
    var file = files[pdfName(name)];
    if (!file) throw new Error('немає файлу «Техкарта ' + name + '.pdf» у папці «Товар»');
    return file.getBlob();
  });

  MailApp.sendEmail({
    to: email,
    name: 'Mary Mar Cake',
    subject: names.length === 1 ? 'Техкарта «' + names[0] + '»' : 'Ваші техкарти: ' + names.length + ' шт.',
    body: 'Дякуємо за замовлення!\n\nУ вкладенні:\n' +
      names.map(function (name) { return '• Техкарта «' + name + '»'; }).join('\n') +
      '\n\nПитання за рецептом? Пишіть Марії в Direct: https://www.instagram.com/marymar.cake/' +
      '\n\nMary Mar Cake',
    attachments: attachments
  });
}

function pdfName(name) { return ('Техкарта ' + name + '.pdf').normalize('NFC'); }

// Усі файли папки «Товар»: назва → файл. normalize — бо Mac записує «й» та «ї» інакше.
function pdfFiles() {
  var map = {};
  var it = DriveApp.getFolderById(PDF_FOLDER_ID).getFiles();
  while (it.hasNext()) {
    var file = it.next();
    map[file.getName().normalize('NFC')] = file;
  }
  return map;
}

// Відкрийте адресу /exec у браузері: якщо бачите {"ok":true,...}, скрипт опубліковано правильно.
function doGet() {
  return reply({ ok: true, version: 2, info: 'Mary Mar Cake: приймач заявок працює' });
}

function getSheet(conf) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(conf.name);
  if (!sheet) {
    sheet = ss.insertSheet(conf.name);
    sheet.appendRow(conf.head);
    sheet.getRange(1, 1, 1, conf.head.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  // Таблиця, створена старою версією скрипта, не має нових стовпців — дописуємо їхні назви.
  conf.head.forEach(function (title, i) {
    var cell = sheet.getRange(1, i + 1);
    if (!cell.getValue()) cell.setValue(title).setFontWeight('bold');
  });
  return sheet;
}

function notify(subject, body) {
  // Збій сповіщення не має ламати замовлення: воно вже в таблиці.
  try {
    var to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
    if (to) MailApp.sendEmail(to, subject, body);
  } catch (err) {
    console.error('Сповіщення не надіслано: ' + err);
  }
}

// Обрізає довгі рядки і знешкоджує формули (рядок, що починається з =, + , - або @).
function clean(v, max) {
  var s = String(v == null ? '' : v).trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
