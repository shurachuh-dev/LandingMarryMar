/**
 * Приймач заявок з сайту Mary Mar Cake → Google Таблиця + лист-сповіщення.
 *
 * Куди вставляти: Google Таблиця → Розширення → Apps Script → замініть увесь код цим.
 * Покрокова інструкція — README.md, розділ «Заявки в Google Таблицю».
 *
 * Листи надходять на пошту власника таблиці (акаунт, у якому опубліковано скрипт).
 * Щоб надсилати на іншу адресу, впишіть її в NOTIFY_EMAIL, наприклад 'name@gmail.com'.
 */
var NOTIFY_EMAIL = '';

var SHEETS = {
  order: { name: 'Замовлення', head: ['Дата', 'Email', 'Техкарти', 'Сума, грн', 'Сторінка'] },
  subscribe: { name: 'Підписка', head: ['Дата', 'Email', 'Сторінка'] }
};

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var data = JSON.parse(e.postData.contents);
    var conf = SHEETS[data.type];
    if (!conf) return reply({ ok: false, error: 'unknown type' });

    // Пастка для спам-ботів: це поле на сайті приховане, людина його не заповнює.
    if (data.website) return reply({ ok: true });

    var email = clean(data.email, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return reply({ ok: false, error: 'bad email' });

    var sheet = getSheet(conf);
    var now = new Date();
    var page = clean(data.page, 300);

    if (data.type === 'order') {
      var items = clean(data.items, 1000);
      var total = Number(data.total) || 0;
      sheet.appendRow([now, email, items, total, page]);
      notify('Нове замовлення: ' + total + ' грн',
        'Email покупця: ' + email + '\nТехкарти: ' + items + '\nСума: ' + total + ' грн\nСторінка: ' + page +
        '\n\nУсі заявки: ' + SpreadsheetApp.getActive().getUrl());
    } else {
      sheet.appendRow([now, email, page]);
      notify('Нова підписка на рецепти',
        'Email: ' + email + '\nСторінка: ' + page + '\n\nУсі підписники: ' + SpreadsheetApp.getActive().getUrl());
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Відкрийте адресу /exec у браузері: якщо бачите {"ok":true,...}, скрипт опубліковано правильно.
function doGet() {
  return reply({ ok: true, info: 'Mary Mar Cake: приймач заявок працює' });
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
  return sheet;
}

function notify(subject, body) {
  var to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
  if (to) MailApp.sendEmail(to, subject, body);
}

// Обрізає довгі рядки і знешкоджує формули (рядок, що починається з =, + , - або @).
function clean(v, max) {
  var s = String(v == null ? '' : v).trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Перший запуск: оберіть цю функцію вгорі редактора й натисніть «Виконати»,
// щоб Google попросив дозволи (доступ до таблиці й надсилання листів).
function setup() {
  getSheet(SHEETS.order);
  getSheet(SHEETS.subscribe);
  notify('Mary Mar Cake: сповіщення налаштовано', 'Сюди приходитимуть нові замовлення й підписки з сайту.');
}
