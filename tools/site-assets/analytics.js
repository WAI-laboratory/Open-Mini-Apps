(() => {
  if (navigator.globalPrivacyControl === true || navigator.doNotTrack === '1') return;

  function recordClick(click) {
    if (!click.isTrusted || !(click.target instanceof Element)) return;
    const link = click.target.closest('a[data-miniapp-event]');
    if (!link) return;

    const { miniappId: appId, miniappVersion: version, miniappEvent: event, miniappSection: section } = link.dataset;
    const body = { appId, version, event, host: 'web' };
    if (section) body.section = section;
    void fetch('/api/mini-apps/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      keepalive: true,
      referrerPolicy: 'no-referrer',
    }).catch(() => {});
  }

  document.addEventListener('click', recordClick);
  document.addEventListener('auxclick', (click) => {
    if (click.button === 1) recordClick(click);
  });
})();
