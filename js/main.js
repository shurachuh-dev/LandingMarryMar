// Інтерактив лендінгу: FAQ, калькулятор, підписка, меню, шапка, оплата.
(function () {
  'use strict';

  /* ---------- Куди надходять заявки: Google Таблиця ----------
     Сюди вставте адресу веб-застосунку Google Apps Script (закінчується на /exec).
     Як її отримати — README, розділ «Заявки в Google Таблицю».
     Поки рядок порожній, форми працюють у демо-режимі й нікуди нічого не надсилають. */
  var SHEETS_URL = 'https://script.google.com/macros/s/AKfycbyQm_q41BId30spVGt1pkZkCdaOQ9emjkbzMJjRtwPlroIF73lzTB2H2kP6A7-WDd5I/exec';

  // Надсилає заявку в таблицю. data.type: 'order' (замовлення) або 'subscribe' (підписка).
  function sendToSheet(data) {
    if (!SHEETS_URL) {
      return new Promise(function (resolve) { setTimeout(resolve, 800); });
    }
    data.page = location.href;
    // text/plain — «простий» запит без попередньої перевірки CORS, яку Google Apps Script не підтримує.
    return fetch(SHEETS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(data)
    }).then(function (r) { return r.json(); })
      .then(function (res) { if (!res || !res.ok) throw new Error('save failed'); return res; });
  }

  // Подія для Google Analytics (див. js/analytics.js). На localhost лише записується в dataLayer.
  function track(name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
  }

  /* ---------- FAQ: відкритий лише один пункт ---------- */
  function initFaq() {
    var items = Array.prototype.slice.call(document.querySelectorAll('.faq-item'));
    if (!items.length) return;

    function setOpen(item, open) {
      var btn = item.querySelector('.faq-q');
      var answer = item.querySelector('.faq-a');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      item.querySelector('.faq-sign').textContent = open ? '−' : '+';
      answer.hidden = !open;
    }

    // Стартовий стан як у макеті: відкрите перше питання.
    items.forEach(function (item, i) { setOpen(item, i === 0); });

    items.forEach(function (item) {
      item.querySelector('.faq-q').addEventListener('click', function () {
        var wasOpen = this.getAttribute('aria-expanded') === 'true';
        items.forEach(function (other) { setOpen(other, false); });
        if (!wasOpen) setOpen(item, true);
      });
    });
  }

  /* ---------- Калькулятор: коефіцієнт = (новий Ø / старий Ø)² ---------- */
  function initCalc() {
    var from = document.getElementById('d1');
    var to = document.getElementById('d2');
    var amt = document.getElementById('d3');
    var factorOut = document.getElementById('calc-factor');
    var resultOut = document.getElementById('calc-result');
    if (!from || !to || !amt || !factorOut || !resultOut) return;

    function num(input) {
      var v = String(input.value).trim().replace(',', '.');
      return v === '' ? NaN : parseFloat(v);
    }
    function fmt(n) {
      return (Math.round(n * 100) / 100).toString().replace('.', ',');
    }

    function update() {
      var f = num(from), t = num(to), a = num(amt);
      var ok = f > 0 && t > 0 && a >= 0;
      if (!ok) {
        factorOut.textContent = '× —';
        resultOut.textContent = '— г';
        return;
      }
      var factor = (t / f) * (t / f);
      factorOut.textContent = '× ' + fmt(factor);
      resultOut.textContent = Math.round(a * factor) + ' г';
    }

    [from, to, amt].forEach(function (el) { el.addEventListener('input', update); });
    update();
  }

  /* ---------- Мобільне меню ---------- */
  function initMenu() {
    var nav = document.querySelector('.nav');
    var burger = document.querySelector('.burger');
    if (!nav || !burger) return;

    function setOpen(open) {
      nav.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? 'Закрити меню' : 'Меню');
    }

    burger.addEventListener('click', function () {
      setOpen(!nav.classList.contains('is-open'));
    });
    nav.querySelectorAll('ul a').forEach(function (a) {
      a.addEventListener('click', function () { setOpen(false); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        setOpen(false);
        burger.focus();
      }
    });
    document.addEventListener('click', function (e) {
      if (nav.classList.contains('is-open') && !nav.contains(e.target)) setOpen(false);
    });
  }

  /* ---------- Закріплена шапка: біла з тінню після прокрутки ---------- */
  function initTopbar() {
    var bar = document.querySelector('.topbar');
    if (!bar) return;
    function update() { bar.classList.toggle('is-stuck', window.scrollY > 8); }
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  /* ---------- Покупка (демо): вікно оплати ---------- */
  function initCheckout() {
    var dlg = document.getElementById('checkout');
    if (!dlg || typeof dlg.showModal !== 'function') return;

    var form = document.getElementById('co-form');
    var success = dlg.querySelector('.co-success');
    var item = dlg.querySelector('.co-item');
    var itemImg = dlg.querySelector('.co-item-img');
    var itemName = dlg.querySelector('.co-item-name');
    var itemDesc = dlg.querySelector('.co-item-desc');
    var itemPrice = dlg.querySelector('.co-item-price');
    var extra = dlg.querySelector('.co-extra');
    var extraList = dlg.querySelector('.co-extra-list');
    var email = document.getElementById('co-email');
    var emailErr = document.getElementById('co-email-err');
    var agree = document.getElementById('co-agree');
    var agreeErr = document.getElementById('co-agree-err');
    var totalOut = document.getElementById('co-total');
    var submit = document.getElementById('co-submit');
    var sendErr = document.getElementById('co-send-err');
    var title = document.getElementById('co-title');
    // Сенсорний екран без миші (телефон, планшет).
    var touchScreen = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    var opener = null;
    var current = null;
    var pay = document.getElementById('co-pay');
    var payTitle = document.getElementById('co-pay-title');
    var paySum = document.getElementById('co-pay-sum');
    var payText = document.getElementById('co-pay-text');
    var payNext = document.getElementById('co-pay-next');
    var totalOld = document.getElementById('co-total-old');
    var promoInput = document.getElementById('co-promo');
    var promoBtn = document.getElementById('co-promo-apply');
    var promoMsg = document.getElementById('co-promo-msg');
    var promo = { code: '', percent: 0 }; // застосований промокод
    var visit = 0; // номер відкриття вікна: відповіді для вже закритого вікна ігноруємо

    function price(text) { return parseInt(String(text).replace(/\D/g, ''), 10) || 0; }
    function money(n) { return n + ' грн'; }
    function plural(n) {
      var m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return n + ' техкарту';
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' техкарти';
      return n + ' техкарт';
    }

    // Дані беремо з картки на сторінці: назва, фото, ціна.
    function readProduct(btn) {
      var card = btn.closest('.product, .pack');
      var img = card.querySelector('img');
      var old = card.querySelector('.price-old');
      return {
        oldPrice: old ? price(old.textContent) : 0,
        id: btn.getAttribute('data-buy'),
        isPack: card.classList.contains('pack'),
        name: card.querySelector('h3').textContent.trim(),
        desc: card.classList.contains('pack') ? card.querySelector('p').textContent.trim() : 'Техкарта у PDF',
        img: img ? (img.currentSrc || img.src) : '',
        price: price(card.querySelector('.price').textContent)
      };
    }
    var flavors = Array.prototype.map.call(document.querySelectorAll('.product .cart-btn'), readProduct);

    function selectedExtras() {
      return Array.prototype.filter.call(extraList.querySelectorAll('input:checked'), function () { return true; })
        .map(function (input) {
          return flavors.filter(function (f) { return f.id === input.value; })[0];
        });
    }

    function updateTotal() {
      var full = current.price;
      selectedExtras().forEach(function (f) { full += f.price; });
      var sum = Math.round(full * (100 - promo.percent) / 100);
      totalOld.hidden = !promo.percent;
      totalOld.textContent = money(full);
      totalOut.textContent = money(sum);
      submit.textContent = 'Оплатити ' + money(sum);
    }

    function promoCode() { return promoInput.value.trim().toUpperCase(); }
    function promoNote(text, bad) {
      promoMsg.textContent = text;
      promoMsg.hidden = !text;
      promoMsg.classList.toggle('is-bad', !!bad);
      promoInput.setAttribute('aria-invalid', bad ? 'true' : 'false');
    }
    function resetPromo() {
      promo = { code: '', percent: 0 };
      promoNote('');
      updateTotal();
    }

    // Коди зберігаються у скрипті таблиці (PROMO_CODES), тут лише питаємо, чи код дійсний.
    function applyPromo() {
      var code = promoCode();
      resetPromo();
      if (!code) return;
      var v = visit;
      promoBtn.disabled = submit.disabled = true;
      promoNote('Перевіряємо…');
      sendToSheet({ type: 'promo', promo: code }).then(function (res) {
        if (v !== visit || code !== promoCode()) return;
        if (!res || !res.valid) { promoNote('Такого промокоду немає', true); return; }
        promo = { code: code, percent: res.percent };
        promoNote('Знижка ' + res.percent + '% застосована');
        updateTotal();
      }).catch(function () {
        if (v === visit && code === promoCode()) promoNote('Не вдалося перевірити промокод. Спробуйте ще раз.', true);
      }).then(function () {
        if (v === visit) promoBtn.disabled = submit.disabled = false;
      });
    }

    function showError(input, err, show) {
      err.hidden = !show;
      input.setAttribute('aria-invalid', show ? 'true' : 'false');
    }

    function open(btn) {
      visit++;
      opener = btn;
      current = readProduct(btn);

      form.reset();
      form.hidden = false;
      success.hidden = true;
      pay.hidden = true;
      promo = { code: '', percent: 0 };
      promoNote('');
      promoBtn.disabled = false;
      sendErr.hidden = true;
      showError(email, emailErr, false);
      showError(agree, agreeErr, false);
      submit.disabled = false;

      itemName.textContent = current.name;
      itemDesc.textContent = current.desc;
      itemPrice.textContent = '';
      if (current.oldPrice) {
        var s = document.createElement('s');
        s.className = 'price-old';
        s.textContent = money(current.oldPrice);
        itemPrice.appendChild(s);
        itemPrice.appendChild(document.createTextNode(' '));
      }
      itemPrice.appendChild(document.createTextNode(money(current.price)));
      itemImg.hidden = !current.img;
      item.classList.toggle('no-img', !current.img);
      if (current.img) { itemImg.src = current.img; itemImg.alt = ''; }

      // Інші смаки можна додати лише до окремої техкарти, не до пакетів.
      extraList.innerHTML = '';
      extra.hidden = current.isPack;
      if (!current.isPack) {
        flavors.forEach(function (f) {
          if (f.id === current.id) return;
          var label = document.createElement('label');
          var input = document.createElement('input');
          input.type = 'checkbox';
          input.value = f.id;
          var name = document.createElement('span');
          name.textContent = f.name;
          var p = document.createElement('span');
          p.className = 'co-x-price';
          p.textContent = '+' + money(f.price);
          label.appendChild(input); label.appendChild(name); label.appendChild(p);
          extraList.appendChild(label);
        });
      }

      updateTotal();
      document.documentElement.classList.add('modal-open');
      dlg.showModal();
      // На телефоні не ставимо курсор у поле одразу, інакше відкривається клавіатура.
      // Фокус — на заголовок вікна; клавіатура з'явиться, коли людина сама торкнеться поля email.
      if (touchScreen) {
        title.setAttribute('tabindex', '-1');
        title.focus({ preventScroll: true });
      } else {
        email.focus();
      }
    }

    // Гортання вікна пальцем ховає клавіатуру (як у звичайних застосунках).
    dlg.addEventListener('touchmove', function () {
      if (document.activeElement === email) email.blur();
    }, { passive: true });

    function unlock() { document.documentElement.classList.remove('modal-open'); }
    function close() {
      unlock();
      if (dlg.open) dlg.close();
    }

    dlg.addEventListener('cancel', unlock); // Esc
    dlg.addEventListener('close', function () {
      unlock();
      if (opener) opener.focus();
    });

    // Клік по затемненню (поза вікном) закриває його.
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    dlg.querySelector('.co-close').addEventListener('click', close);
    success.querySelector('.co-done').addEventListener('click', close);
    extraList.addEventListener('change', updateTotal);
    promoBtn.addEventListener('click', applyPromo);
    promoInput.addEventListener('input', function () { if (promo.code || !promoMsg.hidden) resetPromo(); });

    email.addEventListener('input', function () {
      if (email.getAttribute('aria-invalid') === 'true' && isEmail(email.value)) showError(email, emailErr, false);
    });
    agree.addEventListener('change', function () { if (agree.checked) showError(agree, agreeErr, false); });

    function isEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim()); }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      // Код введено, але не застосовано: спершу перевіряємо, щоб людина побачила нову суму.
      if (promoCode() !== promo.code) { applyPromo(); return; }
      var okEmail = isEmail(email.value);
      var okAgree = agree.checked;
      showError(email, emailErr, !okEmail);
      showError(agree, agreeErr, !okAgree);
      if (!okEmail) { email.focus(); return; }
      if (!okAgree) { agree.focus(); return; }

      // Заявка йде в Google Таблицю (див. SHEETS_URL угорі файлу), скрипт створює рахунок monobank.
      var items = [current].concat(selectedExtras());
      var mail = email.value.trim();
      var sum = items.reduce(function (s, it) { return s + it.price; }, 0);
      var v = visit;
      sendErr.hidden = true;
      submit.disabled = true;

      showPay('wait', 'Готуємо оплату…', totalOut.textContent);
      track('begin_checkout', {
        currency: 'UAH',
        value: price(totalOut.textContent),
        coupon: promo.code || undefined,
        items: items.map(function (it) { return { item_id: it.id, item_name: it.name, price: it.price }; })
      });

      sendToSheet({
        type: 'order',
        email: mail,
        ids: items.map(function (it) { return it.id; }),
        items: items.map(function (it) { return it.name; }).join(', '),
        total: sum, // лише для довідки: суму зі знижкою рахує скрипт
        promo: promo.code,
        website: form.elements.website ? form.elements.website.value : ''
      }).then(function (res) {
        if (v !== visit) return;
        if (res.pageUrl) {
          // Сторінка оплати monobank. Після оплати monobank поверне людину сюди з ?order=номер.
          payTitle.textContent = 'Переходимо на сторінку оплати…';
          location.href = res.pageUrl;
          return;
        }
        // Промокод на 100%: платити нічого, техкарти вже надіслано.
        res.email = mail;
        showResult(res);
      }).catch(function () {
        if (v !== visit) return;
        submit.disabled = false;
        pay.hidden = true;
        form.hidden = false;
        sendErr.hidden = false;
      });
    });

    // Екран оплати: state — 'wait' (крутиться), 'ok' або 'fail'.
    function showPay(state, text, sum) {
      form.hidden = true;
      success.hidden = true;
      pay.hidden = false;
      pay.classList.toggle('is-wait', state === 'wait');
      pay.classList.toggle('is-fail', state === 'fail');
      payTitle.textContent = text;
      paySum.textContent = sum || '';
      paySum.hidden = !sum;
      payText.hidden = true;
      payNext.hidden = state === 'wait';
      dlg.scrollTop = 0;
      payTitle.focus();
    }

    // Підсумок замовлення від скрипта: оплачено → «Дякуємо», не пройшла → «Спробуйте ще раз».
    function showResult(res) {
      if (res.state !== 'paid') {
        showPay('fail', 'Оплата не пройшла', money(res.total));
        payNext.textContent = 'Спробувати ще раз';
        payNext.onclick = close;
        return;
      }
      // Покупка в GA4: номер замовлення не дасть порахувати її двічі.
      track('purchase', {
        transaction_id: res.order,
        currency: 'UAH',
        value: res.total,
        items: res.items.map(function (name) { return { item_name: name }; })
      });
      var count = res.pack ? null : res.items.length;
      var text = success.querySelector('.co-success-text');
      // res.sent — скрипт справді надіслав лист. Без цього не обіцяємо, що техкарти вже на пошті.
      text.textContent = res.sent
        ? 'Ми надіслали ' + (count ? plural(count) : 'ваш набір') + ' на ' + res.email + '. Якщо листа немає, перевірте «Спам».'
        : 'Оплату отримано, але лист на ' + res.email + ' поки не надіслано. Напишіть Марії в Direct, і вона надішле техкарти.';
      var list = success.querySelector('.co-success-list');
      list.innerHTML = '';
      res.items.forEach(function (name) {
        var li = document.createElement('li');
        li.textContent = name;
        list.appendChild(li);
      });
      if (res.total > 0) {
        showPay('ok', 'Оплата пройшла успішно', money(res.total));
        payNext.textContent = 'Далі';
        payNext.onclick = function () {
          pay.hidden = true;
          success.hidden = false;
          dlg.scrollTop = 0;
          success.querySelector('.co-title').focus();
        };
        payNext.focus();
      } else {
        pay.hidden = true;
        form.hidden = true;
        success.hidden = false;
        dlg.scrollTop = 0;
        success.querySelector('.co-title').focus();
      }
    }

    // Повернення зі сторінки оплати monobank: адреса сайту з ?order=номер.
    // Питаємо скрипт про стан; monobank може повідомити про оплату із запізненням, тож питаємо кілька разів.
    function resumeOrder() {
      var params = new URLSearchParams(location.search);
      var order = params.get('order');
      if (!order) return;
      params.delete('order');
      var rest = params.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);

      visit++;
      var v = visit;
      opener = null;
      document.documentElement.classList.add('modal-open');
      dlg.showModal();
      showPay('wait', 'Перевіряємо оплату…');

      var tries = 0;
      (function ask() {
        sendToSheet({ type: 'status', order: order }).then(function (res) {
          if (v !== visit) return;
          if (res.state === 'wait' && ++tries < 8) { setTimeout(ask, 2500); return; }
          if (res.state === 'wait') {
            showPay('fail', 'Оплата ще обробляється', money(res.total));
            payText.textContent = 'Щойно вона пройде, техкарти прийдуть на ' + res.email + '.';
            payText.hidden = false;
            payNext.textContent = 'Зрозуміло';
            payNext.onclick = close;
            return;
          }
          showResult(res);
        }).catch(function () {
          if (v !== visit) return;
          if (++tries < 4) { setTimeout(ask, 2500); return; }
          showPay('fail', 'Не вдалося перевірити оплату');
          payText.textContent = 'Якщо гроші списано, техкарти прийдуть на email. Або напишіть Марії в Direct @marymar.cake.';
          payText.hidden = false;
          payNext.textContent = 'Зрозуміло';
          payNext.onclick = close;
        });
      })();
    }

    document.querySelectorAll('[data-buy]').forEach(function (btn) {
      btn.addEventListener('click', function () { open(btn); });
    });
    resumeOrder();

    // Кнопка «Назад» зі сторінки оплати: браузер відновлює сторінку з вікном «Переходимо…» — закриваємо його.
    window.addEventListener('pageshow', function (e) {
      if (e.persisted && dlg.open && !pay.hidden && pay.classList.contains('is-wait')) close();
    });
  }

  /* ---------- Підписка на новинки ----------
     Email іде в ту саму Google Таблицю, що й замовлення (аркуш «Підписка»).
     Якщо згодом знадобляться розсилки, можна перейти на MailerLite: достатньо замінити функцію send(). */
  function initSubscribe() {
    var box = document.getElementById('subscribe');
    if (!box) return;
    var form = box.querySelector('.sub-form');
    var done = box.querySelector('.sub-done');
    var email = document.getElementById('sub-email');
    var emailErr = document.getElementById('sub-email-err');
    var agree = document.getElementById('sub-agree');
    var agreeErr = document.getElementById('sub-agree-err');
    var btn = form.querySelector('button[type="submit"]');
    var emailErrText = emailErr.textContent;

    // Телефон: гортання сторінки пальцем ховає клавіатуру, поки курсор у полі email.
    // Саме рух пальця, а не будь-яка прокрутка: при відкритті клавіатури телефон сам підкручує сторінку.
    document.addEventListener('touchmove', function () {
      if (document.activeElement === email) email.blur();
    }, { passive: true });

    // Email іде в Google Таблицю, на аркуш «Підписка» (див. SHEETS_URL угорі файлу).
    var send = function (mail) {
      return sendToSheet({
        type: 'subscribe',
        email: mail,
        website: form.elements.website ? form.elements.website.value : ''
      });
    };

    function isEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim()); }
    function showError(input, err, show) {
      err.hidden = !show;
      input.setAttribute('aria-invalid', show ? 'true' : 'false');
    }

    email.addEventListener('input', function () {
      if (email.getAttribute('aria-invalid') === 'true' && isEmail(email.value)) showError(email, emailErr, false);
    });
    agree.addEventListener('change', function () { if (agree.checked) showError(agree, agreeErr, false); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      emailErr.textContent = emailErrText;
      var okEmail = isEmail(email.value);
      var okAgree = agree.checked;
      showError(email, emailErr, !okEmail);
      showError(agree, agreeErr, !okAgree);
      if (!okEmail) { email.focus(); return; }
      if (!okAgree) { agree.focus(); return; }

      btn.disabled = true;
      btn.textContent = 'Надсилаємо…';
      send(email.value.trim()).then(function () {
        track('sign_up', { method: 'email' });
        form.hidden = true;
        done.hidden = false;
        done.focus();
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = 'Підписатися';
        emailErr.textContent = 'Не вдалося підписатися. Спробуйте ще раз пізніше.';
        emailErr.hidden = false;
      });
    });
  }

  initFaq();
  initCalc();
  initSubscribe();
  initMenu();
  initTopbar();
  initCheckout();
})();
