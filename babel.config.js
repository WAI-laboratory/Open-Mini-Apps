// Jest only: tests are TypeScript, mini-apps and the kit are browser ES modules.
module.exports = {
  presets: [['@babel/preset-env', { targets: { node: 'current' } }], '@babel/preset-typescript'],
};
