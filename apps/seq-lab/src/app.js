import { createI18n, h, header, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

// Durable data goes in the store (IndexedDB). It survives relaunches and updates.
const store = await openStore({ schema: 1 });
let count = (await store.get('count')) || 0;
const root = document.getElementById('app');

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    h('div', { class: 'mk-card' }, h('p', null, t('count', { n: count }))),
    h(
      'div',
      { class: 'mk-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button',
          onclick: async () => {
            count += 1;
            await store.set('count', count);
            draw();
          },
        },
        t('add'),
      ),
    ),
  );
}

draw();
host.ready();
