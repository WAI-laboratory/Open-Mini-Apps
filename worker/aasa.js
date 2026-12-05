/**
 * apple-app-site-association for universal links. Served by the Worker so it
 * always has Content-Type application/json and never redirects (Apple fetches
 * it without following redirects).
 */
export function appSiteAssociation(appIDs, distPath = '/mini-apps/v1') {
  return {
    applinks: {
      details: [
        {
          appIDs,
          components: [
            { '/': `${distPath}/*`, exclude: true, comment: 'Catalog, packages and browser copies stay on the web.' },
            { '/': '/mini-apps/*/launch', exclude: true, comment: 'Open in browser stays in the browser.' },
            { '/': '/mini-apps/*', comment: "A mini-app's canonical page opens its listing in the host app." },
            { '/': '/mini-apps', comment: 'The directory opens the host app\'s mini-app store.' },
          ],
        },
      ],
    },
  };
}
