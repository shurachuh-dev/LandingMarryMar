/**
 * Приймач заявок з сайту Mary Mar Cake → Google Таблиця + оплата monobank + лист покупцю з техкартами + сповіщення продавцю.
 *
 * Куди вставляти: Google Таблиця → Розширення → Apps Script → замініть увесь код цим.
 * Покрокова інструкція — README.md, розділи «Заявки в Google Таблицю» і «Оплата через monobank».
 *
 * Листи надходять на пошту власника таблиці (акаунт, у якому опубліковано скрипт).
 * Щоб надсилати на іншу адресу, впишіть її в NOTIFY_EMAIL, наприклад 'name@gmail.com'.
 *
 * Токен monobank НЕ пишемо в цей файл (він лежить у відкритому репозиторії).
 * Він зберігається у «Властивостях скрипта»: Налаштування проєкту (⚙) → Властивості скрипта → MONO_TOKEN.
 * Тестовий токен з https://api.monobank.ua/ — оплата будь-якою карткою, гроші не списуються.
 * Для справжніх оплат замініть його на токен з https://web.monobank.ua/ (еквайринг).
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

// Ціни в гривнях. Рахуємо суму тут, а не в браузері, щоб її не можна було підмінити.
// Змінили ціну на сайті — змініть і тут.
var PRICE_ONE = 300;   // одна техкарта
var PRICE_PACK = 1400; // пакет усіх техкарт

// Промокоди: код великими літерами → знижка у відсотках.
// Замовлення зі знижкою 100% проходить без оплати: техкарти надсилаються одразу.
var PROMO_CODES = {
  'SKIDKA': 10,
  'TEST': 100
};

var PACK_ID = 'vsi'; // пакет: надсилаємо всі смаки з PRODUCTS

// Куди повертати покупця після оплати. Інші адреси не приймаємо.
var SITE_URL = 'https://shurachuh-dev.github.io/LandingMarryMar/';
var RETURN_HOSTS = ['shurachuh-dev.github.io', 'localhost', '127.0.0.1'];

var MONO_API = 'https://api.monobank.ua/api/merchant/';

var SHEETS = {
  order: { name: 'Замовлення', head: ['Дата', 'Email', 'Техкарти', 'Сума, грн', 'Сторінка', 'Лист покупцю', 'Промокод', 'Оплата', 'Номер замовлення', 'Рахунок monobank', 'Коди техкарт'] },
  subscribe: { name: 'Підписка', head: ['Дата', 'Email', 'Сторінка'] }
};

// Стани в стовпці «Оплата».
var PAY_WAIT = 'Очікує оплати';
var PAY_OK = 'Оплачено';
var PAY_FREE = 'Без оплати (промокод)';
var PAY_FAIL = 'Не пройшла';

// Перший запуск і після кожного оновлення коду: оберіть цю функцію вгорі редактора й натисніть «Запустити»,
// щоб Google попросив дозволи (таблиця, файли на Диску, листи, запити до monobank).
function setup() {
  getSheet(SHEETS.order);
  getSheet(SHEETS.subscribe);
  var files = pdfFiles();
  Object.keys(PRODUCTS).forEach(function (id) {
    if (!files[pdfName(PRODUCTS[id])]) throw new Error('У папці «Товар» немає файлу: ' + pdfName(PRODUCTS[id]));
  });
  MailApp.getRemainingDailyQuota(); // без дозволу на листи тут буде помилка, а не тиша
  var shop = mono('get', 'details'); // перевіряє токен monobank
  console.log('monobank: токен працює, магазин «' + (shop.merchantName || '?') + '»');
  notify('Mary Mar Cake: сповіщення налаштовано', 'Сюди приходитимуть нові замовлення й підписки з сайту.\nОплата: monobank, магазин «' + (shop.merchantName || '?') + '».');
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    // Повідомлення від monobank про зміну стану оплати (вебхук).
    // Йому не віримо на слово: перепитуємо стан рахунку в monobank своїм токеном.
    if (data.invoiceId && !data.type) {
      checkPayment(findRow('Рахунок monobank', String(data.invoiceId)));
      return reply({ ok: true });
    }

    // Перевірка промокоду з вікна покупки: нічого не записує.
    if (data.type === 'promo') {
      var percent = promoPercent(data.promo);
      return reply({ ok: true, valid: percent > 0, percent: percent });
    }

    // Покупець повернувся зі сторінки оплати: який стан замовлення?
    if (data.type === 'status') {
      var row = findRow('Номер замовлення', clean(data.order, 40));
      if (!row) return reply({ ok: false, error: 'unknown order' });
      return reply(orderState(checkPayment(row)));
    }

    var conf = SHEETS[data.type];
    if (!conf) return reply({ ok: false, error: 'unknown type' });

    // Пастка для спам-ботів: це поле на сайті приховане, людина його не заповнює.
    if (data.website) return reply({ ok: true });

    var email = clean(data.email, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return reply({ ok: false, error: 'bad email' });

    var now = new Date();
    var page = clean(data.page, 300);

    if (data.type === 'order') return reply(newOrder(conf, data, email, page, now));

    saveRow(conf, [now, email, page]);
    notify('Нова підписка на рецепти',
      'Email: ' + email + '\nСторінка: ' + page + '\n\nУсі підписники: ' + SpreadsheetApp.getActive().getUrl());
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err.message || err) });
  }
}

// Нове замовлення: записуємо в таблицю й створюємо рахунок monobank.
function newOrder(conf, data, email, page, now) {
  var ids = normIds(data.ids || idsFromNames(clean(data.items, 1000)));
  var names = ids.map(function (id) { return id === PACK_ID ? 'Пакет усіх техкарт' : PRODUCTS[id]; });
  var full = ids.indexOf(PACK_ID) !== -1 ? PRICE_PACK : ids.length * PRICE_ONE;

  var promo = normPromo(data.promo);
  var discount = promoPercent(promo);
  if (promo && !discount) return { ok: false, error: 'bad promo' };
  var total = Math.round(full * (100 - discount) / 100);
  var promoText = promo ? promo + ' (−' + discount + '%)' : '';
  var orderId = 'MM' + now.getTime().toString(36).toUpperCase() + Utilities.getUuid().slice(0, 6).toUpperCase();
  var items = names.join(', ');

  // 100% знижки: платити нічого, надсилаємо одразу.
  if (total <= 0) {
    var row = saveRow(conf, rowValues(conf, {
      'Дата': now, 'Email': email, 'Техкарти': items, 'Сума, грн': 0, 'Сторінка': page,
      'Лист покупцю': 'Надсилається…', 'Промокод': promoText, 'Оплата': PAY_FREE,
      'Номер замовлення': orderId, 'Коди техкарт': ids.join(',')
    }));
    deliver(row);
    return orderState(row);
  }

  // Спершу рахунок, потім рядок: якщо monobank відмовив, у таблиці не буде «вічного очікування».
  var invoice = mono('post', 'invoice/create', {
    amount: total * 100, // у копійках
    ccy: 980,
    merchantPaymInfo: {
      reference: orderId,
      destination: 'Техкарти Mary Mar Cake: ' + items,
      comment: 'Замовлення ' + orderId
    },
    redirectUrl: returnUrl(page, orderId),
    webHookUrl: ScriptApp.getService().getUrl(),
    validity: 24 * 3600
  });

  saveRow(conf, rowValues(conf, {
    'Дата': now, 'Email': email, 'Техкарти': items, 'Сума, грн': total, 'Сторінка': page,
    'Лист покупцю': 'Після оплати', 'Промокод': promoText, 'Оплата': PAY_WAIT,
    'Номер замовлення': orderId, 'Рахунок monobank': invoice.invoiceId, 'Коди техкарт': ids.join(',')
  }));
  return { ok: true, order: orderId, total: total, pageUrl: invoice.pageUrl };
}

// Звіряє оплату з monobank і, якщо оплачено, один раз надсилає техкарти. Повертає номер рядка.
function checkPayment(row) {
  if (!row) return row;
  var conf = SHEETS.order;
  var sheet = getSheet(conf);
  var lock = LockService.getScriptLock();
  lock.waitLock(25000); // вебхук і сайт можуть спитати одночасно — лист має піти лише раз
  try {
    var pay = cell(sheet, conf, row, 'Оплата');
    if (pay !== PAY_WAIT && pay.indexOf(PAY_FAIL) !== 0) return row; // уже вирішено

    var info = mono('get', 'invoice/status?invoiceId=' + encodeURIComponent(cell(sheet, conf, row, 'Рахунок monobank')));
    var expected = Number(cell(sheet, conf, row, 'Сума, грн')) * 100;
    if (info.status === 'success') {
      var paid = Number(info.finalAmount || info.amount);
      if (paid !== expected) {
        setCell(sheet, conf, row, 'Оплата', PAY_FAIL + ': сума ' + paid / 100 + ' грн замість ' + expected / 100);
        return row;
      }
      setCell(sheet, conf, row, 'Оплата', PAY_OK);
      SpreadsheetApp.flush();
      deliver(row);
    } else if (info.status === 'failure' || info.status === 'expired' || info.status === 'reversed') {
      setCell(sheet, conf, row, 'Оплата', PAY_FAIL + (info.failureReason ? ': ' + info.failureReason : ' (' + info.status + ')'));
    } else {
      setCell(sheet, conf, row, 'Оплата', PAY_WAIT); // created, processing, hold
    }
    return row;
  } finally {
    lock.releaseLock();
  }
}

// Надсилає покупцю PDF і повідомляє продавця. Рядок уже позначено як оплачений або безкоштовний.
function deliver(row) {
  var conf = SHEETS.order;
  var sheet = getSheet(conf);
  var email = cell(sheet, conf, row, 'Email');
  var status = 'Надіслано';
  try {
    sendCards(email, cell(sheet, conf, row, 'Коди техкарт').split(','));
  } catch (err) {
    status = 'ПОМИЛКА: ' + (err.message || err);
  }
  // Лист уже міг піти: збій запису статусу не має показати покупцю помилку й спонукати до повтору.
  try {
    setCell(sheet, conf, row, 'Лист покупцю', status);
  } catch (err) {
    console.error('Статус листа не записано: ' + err);
  }
  var total = cell(sheet, conf, row, 'Сума, грн');
  var promoText = cell(sheet, conf, row, 'Промокод');
  notify((status === 'Надіслано' ? '' : 'ЛИСТ НЕ НАДІСЛАНО! ') + 'Нове замовлення: ' + total + ' грн',
    'Оплата: ' + cell(sheet, conf, row, 'Оплата') + '\nЛист покупцю: ' + status + '\nEmail покупця: ' + email +
    '\nТехкарти: ' + cell(sheet, conf, row, 'Техкарти') + '\nСума: ' + total + ' грн' +
    (promoText ? '\nПромокод: ' + promoText : '') + '\nЗамовлення: ' + cell(sheet, conf, row, 'Номер замовлення') +
    '\n\nУсі заявки: ' + SpreadsheetApp.getActive().getUrl());
}

// Що бачить покупець на сайті. Email показуємо частково.
function orderState(row) {
  var conf = SHEETS.order;
  var sheet = getSheet(conf);
  var pay = cell(sheet, conf, row, 'Оплата');
  var state = pay === PAY_OK || pay === PAY_FREE ? 'paid' : pay === PAY_WAIT ? 'wait' : 'fail';
  var mail = cell(sheet, conf, row, 'Email');
  return {
    ok: true,
    state: state,
    sent: cell(sheet, conf, row, 'Лист покупцю') === 'Надіслано',
    order: cell(sheet, conf, row, 'Номер замовлення'),
    total: Number(cell(sheet, conf, row, 'Сума, грн')),
    items: cell(sheet, conf, row, 'Техкарти').split(', '),
    pack: cell(sheet, conf, row, 'Коди техкарт').split(',').indexOf(PACK_ID) !== -1,
    email: mail.replace(/^([^@]{1,2})[^@]*@/, '$1***@')
  };
}

// Запит до API monobank. Токен — з «Властивостей скрипта».
function mono(method, path, body) {
  var token = PropertiesService.getScriptProperties().getProperty('MONO_TOKEN');
  if (!token) throw new Error('Не вказано MONO_TOKEN у Властивостях скрипта');
  var opts = { method: method, headers: { 'X-Token': token.trim() }, muteHttpExceptions: true };
  if (body) {
    opts.contentType = 'application/json';
    opts.payload = JSON.stringify(body);
  }
  var res = UrlFetchApp.fetch(MONO_API + path, opts);
  var json = {};
  try { json = JSON.parse(res.getContentText() || '{}'); } catch (err) { /* не JSON */ }
  if (res.getResponseCode() !== 200) {
    throw new Error('monobank ' + res.getResponseCode() + ': ' + (json.errText || json.errCode || res.getContentText().slice(0, 200)));
  }
  return json;
}

// Адреса повернення: та сама сторінка сайту + ?order=номер. Чужі адреси замінюємо адресою сайту.
function returnUrl(page, orderId) {
  var m = String(page).match(/^(https?):\/\/([^\/:?#]+)(:\d+)?(\/[^?#]*)?/);
  var base = m && RETURN_HOSTS.indexOf(m[2]) !== -1 ? m[1] + '://' + m[2] + (m[3] || '') + (m[4] || '/') : SITE_URL;
  return base + '?order=' + encodeURIComponent(orderId);
}

function normPromo(v) { return String(v == null ? '' : v).trim().toUpperCase().slice(0, 40); }

// Знижка за промокодом у відсотках; 0 — такого коду немає.
function promoPercent(v) {
  var code = normPromo(v);
  return Object.prototype.hasOwnProperty.call(PROMO_CODES, code) ? PROMO_CODES[code] : 0;
}

// Перевіряє коди техкарт з сайту: лише відомі, без повторів; пакет — окремо.
function normIds(ids) {
  if (!Array.isArray(ids) || !ids.length) throw new Error('сайт не передав список техкарт');
  ids = ids.map(String);
  if (ids.indexOf(PACK_ID) !== -1) return [PACK_ID];
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) {
    if (!Object.prototype.hasOwnProperty.call(PRODUCTS, id)) throw new Error('невідома техкарта: ' + clean(id, 50));
  });
  return ids;
}

// Стара версія сайту надсилає лише назви через кому, без кодів.
function idsFromNames(items) {
  return items.split(', ').map(function (name) {
    if (name === 'Пакет усіх техкарт') return PACK_ID;
    var id = Object.keys(PRODUCTS).filter(function (key) { return PRODUCTS[key] === name; })[0];
    return id || name;
  });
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

// Значення рядка в порядку стовпців таблиці.
function rowValues(conf, obj) {
  return conf.head.map(function (title) { return obj.hasOwnProperty(title) ? obj[title] : ''; });
}

// Номер рядка в «Замовлення», де в стовпці title стоїть value; 0 — не знайдено.
function findRow(title, value) {
  if (!value) return 0;
  var conf = SHEETS.order;
  var sheet = getSheet(conf);
  var col = colOf(sheet, title);
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var found = sheet.getRange(2, col, last - 1, 1).createTextFinder(value).matchEntireCell(true).findNext();
  return found ? found.getRow() : 0;
}

// Стовпці шукаємо за назвою в першому рядку: так працює і зі старою таблицею.
function colOf(sheet, title) {
  var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var i = head.indexOf(title);
  if (i === -1) throw new Error('У таблиці немає стовпця «' + title + '»');
  return i + 1;
}
function cell(sheet, conf, row, title) { return String(sheet.getRange(row, colOf(sheet, title)).getValue()); }
function setCell(sheet, conf, row, title, value) { sheet.getRange(row, colOf(sheet, title)).setValue(value); }

// Лист покупцю з куплених техкарт у PDF.
function sendCards(email, ids) {
  if (!Array.isArray(ids) || !ids.length || !ids[0]) throw new Error('немає списку техкарт');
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
  return reply({ ok: true, version: 3, info: 'Mary Mar Cake: приймач заявок працює' });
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
    var c = sheet.getRange(1, i + 1);
    if (!c.getValue()) c.setValue(title).setFontWeight('bold');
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
