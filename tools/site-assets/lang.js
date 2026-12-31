/* Runs before first paint: picks the page language from the device's ordered
 * language preferences and records it on <html data-locale>. The stylesheet
 * shows only that language; English stays visible when this script is absent. */
(function () {
  'use strict';

  function pick() {
    var tags = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (var i = 0; i < tags.length; i += 1) {
      var tag = String(tags[i]).toLowerCase();
      if (tag.indexOf('ko') === 0) return 'ko';
      if (tag.indexOf('ja') === 0) return 'ja';
      if (tag.indexOf('ru') === 0) return 'ru';
      if (tag.indexOf('nl') === 0) return 'nl';
      if (tag.indexOf('ar') === 0) return 'ar';
      if (tag.indexOf('fr') === 0) return 'fr';
      if (tag.indexOf('es') === 0) return 'es';
      if (tag.indexOf('pt') === 0) return 'pt-BR';
      if (tag.indexOf('zh') === 0) {
        if (tag.indexOf('hant') !== -1 || tag.indexOf('-tw') !== -1 || tag.indexOf('-hk') !== -1 || tag.indexOf('-mo') !== -1) return 'zh-Hant';
        return 'zh-Hans';
      }
      if (tag.indexOf('en') === 0) return 'en';
    }
    return 'en';
  }

  var locale = pick();
  var root = document.documentElement;
  root.setAttribute('data-locale', locale);
  root.setAttribute('lang', locale);
  root.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');

  function localized(id) {
    var node = document.querySelector('#' + id + ' [data-lang="' + locale + '"]');
    return node ? node.textContent : null;
  }

  function localize() {
    var name = localized('app-name') || localized('page-title');
    var site = root.getAttribute('data-site-name') || '';
    if (name) document.title = site ? name + ' · ' + site : name;

    var subtitle = localized('app-subtitle') || localized('page-lead');
    var meta = document.querySelector('meta[name="description"]');
    if (subtitle && meta) meta.setAttribute('content', subtitle);

    var suffix = '-' + locale.toLowerCase();
    document.querySelectorAll('[data-i18n-placeholder-en]').forEach(function (node) {
      var text = node.getAttribute('data-i18n-placeholder' + suffix) || node.getAttribute('data-i18n-placeholder-en');
      if (text) {
        node.setAttribute('placeholder', text);
        node.setAttribute('aria-label', text);
      }
    });
    document.querySelectorAll('[data-i18n-label-en]').forEach(function (node) {
      var text = node.getAttribute('data-i18n-label' + suffix) || node.getAttribute('data-i18n-label-en');
      if (text) node.setAttribute('aria-label', text);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', localize);
  else localize();
})();
