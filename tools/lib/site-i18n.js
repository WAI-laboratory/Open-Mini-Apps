/**
 * Website localization for the app detail pages (tools/site.js).
 *
 * The site is static, so every page carries all supported languages and
 * tools/site-assets/lang.js shows the one the device asks for (navigator
 * languages), before first paint through `data-locale` on <html>. English
 * stays the default when JavaScript is off or the language is not supported.
 *
 * App text comes from the signed catalog in every supported locale. The
 * legacy entries in site-i18n-apps.js are only a fallback for older catalog
 * releases that lack fields.
 */

const translations = require('./site-i18n-apps');

const LOCALES = ["en","ko","ja","zh-Hans","zh-Hant","fr","es","pt-BR","ru","nl","ar"];
const TRANSLATED_LOCALES = ["ja","zh-Hans","zh-Hant","fr","es","pt-BR","ru","nl","ar"];
const DATE_TAGS = {"en":"en-US","ko":"ko-KR","ja":"ja-JP","zh-Hans":"zh-CN","zh-Hant":"zh-TW","fr":"fr-FR","es":"es-ES","pt-BR":"pt-BR","ru":"ru-RU","nl":"nl-NL","ar":"ar-SA"};

const UI = {
  "miniApps": {
    "en": "Mini-apps",
    "ko": "미니앱",
    "ja": "ミニアプリ",
    "zh-Hans": "迷你应用",
    "zh-Hant": "迷你應用",
    "ru": "Мини-приложения",
    "es": "Mini-apps",
    "fr": "Mini-apps",
    "pt-BR": "Mini-apps",
    "nl": "Mini-apps",
    "ar": "تطبيقات مصغرة"
  },
  "openInBrowser": {
    "en": "Open in browser",
    "ko": "브라우저에서 열기",
    "ja": "ブラウザで開く",
    "zh-Hans": "在浏览器中打开",
    "zh-Hant": "在瀏覽器中開啟",
    "ru": "Открыть в браузере",
    "es": "Abrir en el navegador",
    "fr": "Ouvrir dans le navigateur",
    "pt-BR": "Abrir no navegador",
    "nl": "Openen in browser",
    "ar": "فتح في المتصفح"
  },
  "getHost": {
    "en": "Get {name} ({platform})",
    "ko": "{name} 받기 ({platform})",
    "ja": "{name} を入手（{platform}）",
    "zh-Hans": "获取 {name}（{platform}）",
    "zh-Hant": "取得 {name}（{platform}）",
    "ru": "Установить {name} ({platform})",
    "es": "Obtener {name} ({platform})",
    "fr": "Obtenir {name} ({platform})",
    "pt-BR": "Obter {name} ({platform})",
    "nl": "Download {name} ({platform})",
    "ar": "احصل على {name} ({platform})"
  },
  "whatsNew": {
    "en": "What’s new in {version}",
    "ko": "{version}의 새로운 기능",
    "ja": "{version} の新機能",
    "zh-Hans": "{version} 新功能",
    "zh-Hant": "{version} 新功能",
    "ru": "Что нового в {version}",
    "es": "Novedades en {version}",
    "fr": "Nouveautés de {version}",
    "pt-BR": "Novidades na versão {version}",
    "nl": "Wat is er nieuw in {version}",
    "ar": "الجديد في الإصدار {version}"
  },
  "information": {
    "en": "Information",
    "ko": "정보",
    "ja": "情報",
    "zh-Hans": "信息",
    "zh-Hant": "資訊",
    "ru": "Информация",
    "es": "Información",
    "fr": "Informations",
    "pt-BR": "Informações",
    "nl": "Informatie",
    "ar": "معلومات"
  },
  "category": {
    "en": "Category",
    "ko": "카테고리",
    "ja": "カテゴリ",
    "zh-Hans": "分类",
    "zh-Hant": "分類",
    "ru": "Категория",
    "es": "Categoría",
    "fr": "Catégorie",
    "pt-BR": "Categoria",
    "nl": "Categorie",
    "ar": "الفئة"
  },
  "version": {
    "en": "Version",
    "ko": "버전",
    "ja": "バージョン",
    "zh-Hans": "版本",
    "zh-Hant": "版本",
    "ru": "Версия",
    "es": "Versión",
    "fr": "Version",
    "pt-BR": "Versão",
    "nl": "Versie",
    "ar": "الإصدار"
  },
  "download": {
    "en": "Download",
    "ko": "다운로드",
    "ja": "ダウンロード",
    "zh-Hans": "下载",
    "zh-Hant": "下載",
    "ru": "Загрузка",
    "es": "Descarga",
    "fr": "Téléchargement",
    "pt-BR": "Download",
    "nl": "Download",
    "ar": "تنزيل"
  },
  "offline": {
    "en": "Offline",
    "ko": "오프라인",
    "ja": "オフライン",
    "zh-Hans": "离线",
    "zh-Hant": "離線",
    "ru": "Офлайн",
    "es": "Sin conexión",
    "fr": "Hors ligne",
    "pt-BR": "Offline",
    "nl": "Offline",
    "ar": "دون اتصال"
  },
  "network": {
    "en": "Network",
    "ko": "네트워크",
    "ja": "ネットワーク",
    "zh-Hans": "网络",
    "zh-Hant": "網路",
    "ru": "Сеть",
    "es": "Red",
    "fr": "Réseau",
    "pt-BR": "Rede",
    "nl": "Netwerk",
    "ar": "الشبكة"
  },
  "data": {
    "en": "Data",
    "ko": "데이터",
    "ja": "データ",
    "zh-Hans": "数据",
    "zh-Hant": "資料",
    "ru": "Данные",
    "es": "Datos",
    "fr": "Données",
    "pt-BR": "Dados",
    "nl": "Gegevens",
    "ar": "البيانات"
  },
  "ageRating": {
    "en": "Age rating",
    "ko": "연령 등급",
    "ja": "年齢制限",
    "zh-Hans": "年龄分级",
    "zh-Hant": "年齡分級",
    "ru": "Возрастной рейтинг",
    "es": "Clasificación de edad",
    "fr": "Classification par âge",
    "pt-BR": "Classificação etária",
    "nl": "Leeftijdsclassificatie",
    "ar": "تصنيف العمر"
  },
  "identifier": {
    "en": "Identifier",
    "ko": "식별자",
    "ja": "識別子",
    "zh-Hans": "标识符",
    "zh-Hant": "識別碼",
    "ru": "Идентификатор",
    "es": "Identificador",
    "fr": "Identifiant",
    "pt-BR": "Identificador",
    "nl": "Identificatie",
    "ar": "المعرّف"
  },
  "installed": {
    "en": "installed",
    "ko": "설치 기준",
    "ja": "インストール時",
    "zh-Hans": "安装后",
    "zh-Hant": "安裝後",
    "ru": "установлено",
    "es": "instalado",
    "fr": "installé",
    "pt-BR": "instalado",
    "nl": "geïnstalleerd",
    "ar": "مثبّت"
  },
  "connectsOnly": {
    "en": "Connects only to {origins}",
    "ko": "{origins}에만 연결합니다",
    "ja": "{origins} にのみ接続します",
    "zh-Hans": "仅连接到 {origins}",
    "zh-Hant": "僅連線到 {origins}",
    "ru": "Подключается только к {origins}",
    "es": "Solo se conecta a {origins}",
    "fr": "Se connecte uniquement à {origins}",
    "pt-BR": "Conecta-se apenas a {origins}",
    "nl": "Verbinden alleen met {origins}",
    "ar": "يتصل فقط بـ {origins}"
  },
  "noNetwork": {
    "en": "Makes no network requests",
    "ko": "네트워크 요청을 하지 않습니다",
    "ja": "ネットワークリクエストは行いません",
    "zh-Hans": "不发起网络请求",
    "zh-Hant": "不發出網路請求",
    "ru": "Не делает сетевых запросов",
    "es": "No realiza solicitudes de red",
    "fr": "Aucune requête réseau",
    "pt-BR": "Não faz solicitações de rede",
    "nl": "Verstuurt geen netwerkverzoeken",
    "ar": "لا يرسل طلبات شبكة"
  },
  "reportQuestion": {
    "en": "Something wrong or inappropriate?",
    "ko": "문제가 있거나 부적절한가요?",
    "ja": "問題や不適切な内容がありますか？",
    "zh-Hans": "有问题或不合适的内容吗？",
    "zh-Hant": "有問題或不適當的內容嗎？",
    "ru": "Что-то не так или неуместно?",
    "es": "¿Algo está mal o es inapropiado?",
    "fr": "Un problème ou un contenu inapproprié ?",
    "pt-BR": "Algo errado ou inapropriado?",
    "nl": "Iets mis of ongepast?",
    "ar": "هل هناك خطأ أو محتوى غير مناسب؟"
  },
  "reportAction": {
    "en": "Report a problem",
    "ko": "문제 신고",
    "ja": "問題を報告",
    "zh-Hans": "报告问题",
    "zh-Hant": "回報問題",
    "ru": "Сообщить о проблеме",
    "es": "Informar de un problema",
    "fr": "Signaler un problème",
    "pt-BR": "Denunciar um problema",
    "nl": "Een probleem melden",
    "ar": "الإبلاغ عن مشكلة"
  },
  "footerLicense": {
    "en": "Open source under the MIT License",
    "ko": "MIT 라이선스로 공개된 오픈 소스",
    "ja": "MIT ライセンスのオープンソース",
    "zh-Hans": "MIT 许可的开源项目",
    "zh-Hant": "MIT 授權的開放原始碼專案",
    "ru": "Открытый исходный код под лицензией MIT",
    "es": "Código abierto con licencia MIT",
    "fr": "Open source sous licence MIT",
    "pt-BR": "Código aberto sob licença MIT",
    "nl": "Open source onder MIT-licentie",
    "ar": "مفتوح المصدر بترخيص MIT"
  },
  "footerContribute": {
    "en": "Contribute a mini-app",
    "ko": "미니앱 만들기",
    "ja": "ミニアプリを作る",
    "zh-Hans": "制作迷你应用",
    "zh-Hant": "製作迷你應用",
    "ru": "Создать мини-приложение",
    "es": "Contribuir con una mini-app",
    "fr": "Proposer une mini-app",
    "pt-BR": "Enviar uma mini-app",
    "nl": "Een mini-app bijdragen",
    "ar": "أضف تطبيقًا مصغرًا"
  },
  "footerContact": {
    "en": "Contact",
    "ko": "문의",
    "ja": "お問い合わせ",
    "zh-Hans": "联系",
    "zh-Hant": "聯絡",
    "ru": "Связаться",
    "es": "Contacto",
    "fr": "Contact",
    "pt-BR": "Contato",
    "nl": "Contact",
    "ar": "تواصل"
  },
  "directoryLead": {
    "en": "Open any of them in the browser, or install them in a host app, where most keep working offline.",
    "ko": "브라우저에서 바로 열거나 호스트 앱에 설치하세요. 대부분 오프라인에서도 동작합니다.",
    "ja": "ブラウザですぐに開くか、ホストアプリにインストールしてください。多くはオフラインでも動作します。",
    "zh-Hans": "可直接在浏览器中打开，或安装到宿主应用中，大多数都能离线使用。",
    "zh-Hant": "可直接在瀏覽器中開啟，或安裝到宿主應用中，大多數都能離線使用。",
    "ru": "Открывайте их в браузере или устанавливайте в хост-приложение — большинство работает офлайн.",
    "es": "Abre cualquiera en el navegador o instálalos en una app anfitriona, donde la mayoría siguen funcionando sin conexión.",
    "fr": "Ouvrez-les dans le navigateur ou installez-les dans une app hôte, où la plupart fonctionnent hors ligne.",
    "pt-BR": "Abra qualquer uma no navegador ou instale em um app hospedeiro, onde a maioria continua funcionando offline.",
    "nl": "Open een app in de browser of installeer ze in een host-app, waar de meeste offline blijven werken.",
    "ar": "افتح أي منها في المتصفح أو ثبّتها في تطبيق مستضيف، حيث يعمل معظمها دون اتصال."
  },
  "searchPlaceholder": {
    "en": "Search mini-apps",
    "ko": "미니앱 검색",
    "ja": "ミニアプリを検索",
    "zh-Hans": "搜索迷你应用",
    "zh-Hant": "搜尋迷你應用",
    "ru": "Поиск мини-приложений",
    "es": "Buscar mini-apps",
    "fr": "Rechercher des mini-apps",
    "pt-BR": "Buscar mini-apps",
    "nl": "Mini-apps zoeken",
    "ar": "ابحث في التطبيقات المصغرة"
  },
  "all": {
    "en": "All",
    "ko": "전체",
    "ja": "すべて",
    "zh-Hans": "全部",
    "zh-Hant": "全部",
    "ru": "Все",
    "es": "Todo",
    "fr": "Tout",
    "pt-BR": "Tudo",
    "nl": "Alle",
    "ar": "الكل"
  },
  "noMatch": {
    "en": "No mini-app matches your search.",
    "ko": "검색과 일치하는 미니앱이 없습니다.",
    "ja": "検索に一致するミニアプリはありません。",
    "zh-Hans": "没有匹配的迷你应用。",
    "zh-Hant": "沒有符合的迷你應用。",
    "ru": "Нет мини-приложений по вашему запросу.",
    "es": "Ninguna mini-app coincide con tu búsqueda.",
    "fr": "Aucune mini-app ne correspond à votre recherche.",
    "pt-BR": "Nenhuma mini-app corresponde à sua busca.",
    "nl": "Geen mini-app komt overeen met je zoekopdracht.",
    "ar": "لا يوجد تطبيق مصغر يطابق بحثك."
  },
  "discoverFeatured": {
    "en": "Editor’s picks",
    "ko": "에디터 추천",
    "ja": "編集部のおすすめ",
    "zh-Hans": "编辑推荐",
    "zh-Hant": "編輯推薦",
    "ru": "Выбор редакции",
    "es": "Selección del editor",
    "fr": "Choix de la rédaction",
    "pt-BR": "Escolhas do editor",
    "nl": "Keuzes van de redactie",
    "ar": "اختيارات المحرر"
  },
  "discoverTrending": {
    "en": "Popular this week",
    "ko": "이번 주 인기",
    "ja": "今週の人気",
    "zh-Hans": "本周热门",
    "zh-Hant": "本週熱門",
    "ru": "Популярно на этой неделе",
    "es": "Populares esta semana",
    "fr": "Populaires cette semaine",
    "pt-BR": "Populares esta semana",
    "nl": "Populair deze week",
    "ar": "الأكثر رواجًا هذا الأسبوع"
  },
  "discoverPopular": {
    "en": "Popular this month",
    "ko": "최근 30일 인기",
    "ja": "過去30日の人気",
    "zh-Hans": "近30天热门",
    "zh-Hant": "近30天熱門",
    "ru": "Популярно за 30 дней",
    "es": "Populares este mes",
    "fr": "Populaires ce mois-ci",
    "pt-BR": "Populares este mês",
    "nl": "Populair deze maand",
    "ar": "الأكثر رواجًا هذا الشهر"
  },
  "discoverNew": {
    "en": "New mini-apps",
    "ko": "새로 나온 미니앱",
    "ja": "新着ミニアプリ",
    "zh-Hans": "最新迷你应用",
    "zh-Hant": "最新迷你應用",
    "ru": "Новые мини-приложения",
    "es": "Nuevas mini-apps",
    "fr": "Nouvelles mini-apps",
    "pt-BR": "Novas mini-apps",
    "nl": "Nieuwe mini-apps",
    "ar": "تطبيقات مصغرة جديدة"
  },
  "screenshots": {
    "en": "Screenshots",
    "ko": "스크린샷",
    "ja": "スクリーンショット",
    "zh-Hans": "截图",
    "zh-Hant": "截圖",
    "ru": "Скриншоты",
    "es": "Capturas de pantalla",
    "fr": "Captures d’écran",
    "pt-BR": "Capturas de tela",
    "nl": "Screenshots",
    "ar": "لقطات الشاشة"
  }
};

const OFFLINE = {
  "full": {
    "en": "Works offline",
    "ko": "오프라인 사용 가능",
    "ja": "オフラインで使えます",
    "zh-Hans": "可离线使用",
    "zh-Hant": "可離線使用",
    "ru": "Работает офлайн",
    "es": "Funciona sin conexión",
    "fr": "Fonctionne hors ligne",
    "pt-BR": "Funciona offline",
    "nl": "Werkt offline",
    "ar": "يعمل دون اتصال"
  },
  "partial": {
    "en": "Works offline · some features need internet",
    "ko": "오프라인 사용 가능 · 일부 기능은 인터넷 필요",
    "ja": "オフラインで使えます · 一部の機能にはインターネットが必要です",
    "zh-Hans": "可离线使用 · 部分功能需要网络",
    "zh-Hant": "可離線使用 · 部分功能需要網路",
    "ru": "Работает офлайн · некоторым функциям нужен интернет",
    "es": "Funciona sin conexión · algunas funciones necesitan internet",
    "fr": "Fonctionne hors ligne · certaines fonctions nécessitent internet",
    "pt-BR": "Funciona offline · alguns recursos precisam de internet",
    "nl": "Werkt offline · sommige functies hebben internet nodig",
    "ar": "يعمل دون اتصال · بعض الميزات تحتاج إلى الإنترنت"
  },
  "none": {
    "en": "Needs internet",
    "ko": "인터넷 필요",
    "ja": "インターネットが必要です",
    "zh-Hans": "需要网络",
    "zh-Hant": "需要網路",
    "ru": "Нужен интернет",
    "es": "Necesita internet",
    "fr": "Nécessite internet",
    "pt-BR": "Precisa de internet",
    "nl": "Heeft internet nodig",
    "ar": "يحتاج إلى الإنترنت"
  }
};

const CATEGORIES = {
  "utilities": {
    "en": "Utilities",
    "ko": "유틸리티",
    "ja": "ユーティリティ",
    "zh-Hans": "实用工具",
    "zh-Hant": "實用工具",
    "ru": "Утилиты",
    "es": "Utilidades",
    "fr": "Utilitaires",
    "pt-BR": "Utilitários",
    "nl": "Hulpprogramma’s",
    "ar": "أدوات مساعدة"
  },
  "productivity": {
    "en": "Productivity",
    "ko": "생산성",
    "ja": "生産性",
    "zh-Hans": "效率",
    "zh-Hant": "效率",
    "ru": "Продуктивность",
    "es": "Productividad",
    "fr": "Productivité",
    "pt-BR": "Produtividade",
    "nl": "Productiviteit",
    "ar": "الإنتاجية"
  },
  "developer": {
    "en": "Developer",
    "ko": "개발자",
    "ja": "開発者",
    "zh-Hans": "开发者",
    "zh-Hant": "開發者",
    "ru": "Для разработчиков",
    "es": "Desarrollo",
    "fr": "Développeur",
    "pt-BR": "Desenvolvimento",
    "nl": "Ontwikkelaar",
    "ar": "المطور"
  },
  "education": {
    "en": "Education",
    "ko": "교육",
    "ja": "教育",
    "zh-Hans": "教育",
    "zh-Hant": "教育",
    "ru": "Образование",
    "es": "Educación",
    "fr": "Éducation",
    "pt-BR": "Educação",
    "nl": "Onderwijs",
    "ar": "التعليم"
  },
  "lifestyle": {
    "en": "Lifestyle",
    "ko": "라이프스타일",
    "ja": "ライフスタイル",
    "zh-Hans": "生活",
    "zh-Hant": "生活",
    "ru": "Стиль жизни",
    "es": "Estilo de vida",
    "fr": "Style de vie",
    "pt-BR": "Estilo de vida",
    "nl": "Lifestyle",
    "ar": "نمط الحياة"
  },
  "finance": {
    "en": "Finance",
    "ko": "금융",
    "ja": "ファイナンス",
    "zh-Hans": "财务",
    "zh-Hant": "財務",
    "ru": "Финансы",
    "es": "Finanzas",
    "fr": "Finance",
    "pt-BR": "Finanças",
    "nl": "Financiën",
    "ar": "المال"
  },
  "games": {
    "en": "Games",
    "ko": "게임",
    "ja": "ゲーム",
    "zh-Hans": "游戏",
    "zh-Hant": "遊戲",
    "ru": "Игры",
    "es": "Juegos",
    "fr": "Jeux",
    "pt-BR": "Jogos",
    "nl": "Spellen",
    "ar": "الألعاب"
  }
};

function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

function ordered(values) {
  return LOCALES.filter((locale) => values[locale]).map((locale) => ({ locale, text: values[locale] }));
}

function uiValues(key, vars = {}) {
  const table = UI[key];
  if (!table) throw new Error(`Unknown UI string: ${key}`);
  return ordered(Object.fromEntries(LOCALES.map((locale) => [locale, fill(table[locale] ?? table.en, vars)])));
}

function appValues(app, field) {
  const legacy = translations[app.id];
  const values = {};
  for (const locale of LOCALES) {
    const text = app[field]?.[locale] ?? legacy?.[locale]?.[field];
    if (text) values[locale] = text;
  }
  if (!values.en) values.en = app[field]?.en ?? '';
  return ordered(values);
}

function privacyValues(app) {
  return appValues({ ...app, privacy: app.privacy.summary }, 'privacy');
}

function releaseNoteValues(app) {
  const legacy = translations[app.id];
  const values = {};
  for (const locale of LOCALES) {
    const text = app.releaseNotes?.[locale]
      ?? (legacy && legacy.version === app.version ? legacy[locale]?.releaseNotes : undefined);
    if (text) values[locale] = text;
  }
  if (!values.en) values.en = app.releaseNotes?.en ?? '';
  return ordered(values);
}

function categoryValues(categoryId, catalogName = {}) {
  const values = {};
  for (const locale of LOCALES) {
    const text = catalogName[locale] ?? CATEGORIES[categoryId]?.[locale];
    if (text) values[locale] = text;
  }
  if (!values.en) values.en = catalogName.en ?? categoryId;
  return ordered(values);
}

function offlineValues(state) {
  return ordered(OFFLINE[state] ?? OFFLINE.none);
}

function dateValues(iso) {
  const date = new Date(iso);
  return LOCALES.map((locale) => ({
    locale,
    text: date.toLocaleDateString(DATE_TAGS[locale], { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }),
  }));
}

/** Fields a locale is missing, for the build warning. */
function missingTranslations(app) {
  const legacy = translations[app.id];
  const missing = [];
  for (const locale of LOCALES) {
    if (locale === 'en') continue;
    for (const field of ['name', 'subtitle', 'description', 'privacy']) {
      const text = field === 'privacy'
        ? app.privacy?.summary?.[locale] ?? legacy?.[locale]?.privacy
        : app[field]?.[locale] ?? legacy?.[locale]?.[field];
      if (!text) missing.push(`${locale}:${field}`);
    }
    if (!app.releaseNotes?.[locale] && !(legacy && legacy.version === app.version && legacy[locale]?.releaseNotes)) {
      missing.push(`${locale}:releaseNotes`);
    }
  }
  return missing;
}

module.exports = {
  LOCALES,
  TRANSLATED_LOCALES,
  uiValues,
  appValues,
  privacyValues,
  releaseNoteValues,
  categoryValues,
  offlineValues,
  dateValues,
  missingTranslations,
};
