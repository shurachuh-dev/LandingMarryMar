// Аналітика: Google Analytics 4 і Microsoft Clarity.
// Працює лише на живому сайті: перегляди й тестові покупки з localhost у статистику не потрапляють.
(function () {
  'use strict';

  var GA_ID = 'G-Y1LEQ8YBB9'; // GA4 → Адміністратор → Потоки даних → Ідентифікатор показника
  var CLARITY_ID = 'zx7v6zycu9'; // Clarity → Settings → Overview → Project ID
  var LIVE_HOST = 'shurachuh-dev.github.io';

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };

  if (location.hostname !== LIVE_HOST) return; // localhost: події лише складаються в dataLayer

  function load(src) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  }

  if (GA_ID) {
    load('https://www.googletagmanager.com/gtag/js?id=' + GA_ID);
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
  }

  if (CLARITY_ID) {
    window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    load('https://www.clarity.ms/tag/' + CLARITY_ID);
  }
})();
