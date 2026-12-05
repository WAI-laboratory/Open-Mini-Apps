module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  modulePathIgnorePatterns: ['<rootDir>/public/', '<rootDir>/dist/', '<rootDir>/.mini-apps/', '<rootDir>/.wrangler/'],
  transform: { '^.+\\.(ts|js)$': 'babel-jest' },
};
