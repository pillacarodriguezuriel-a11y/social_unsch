import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@social-unsch/feed-domain$': '<rootDir>/../../packages/feed-domain/src/index.ts',
    '^@social-unsch/contracts$': '<rootDir>/../../packages/contracts/src/index.ts',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      { tsconfig: 'tsconfig.jest.json', isolatedModules: true },
    ],
  },
  testMatch: ['**/tests/real/**/*.real.test.ts'],
  testTimeout: 90000,
  verbose: true,
  maxWorkers: 1,
};

export default config;
