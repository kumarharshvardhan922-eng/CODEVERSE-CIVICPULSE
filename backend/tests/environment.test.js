const { validateEnvironment } = require('../src/config/environment');

describe('Environment validation', () => {
  const validEnv = {
    PORT: '4000',
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/civicpulse_test',
    FRONTEND_URL: 'http://localhost:3000',
    ACCESS_TOKEN_SECRET: 'test-access-token-secret-123456',
    SESSION_SECRET: 'test-session-secret-1234567890',
    UPLOAD_PROVIDER: 'local',
    UPLOAD_DIRECTORY: './uploads',
    MAX_UPLOAD_MB: '5',
  };

  test('passes with all required variables', () => {
    const parsed = validateEnvironment(validEnv, { exitOnError: false });
    expect(parsed.PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.MAX_UPLOAD_MB).toBe(5);
  });

  test('throws a clear message when required variables are missing', () => {
    expect(() =>
      validateEnvironment({ PORT: '4000' }, { exitOnError: false })
    ).toThrow(/Startup environment validation failed:/);
  });
});
