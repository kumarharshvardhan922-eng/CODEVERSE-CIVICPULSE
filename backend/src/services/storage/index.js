const { getEnv } = require('../../config/environment');
const LocalStorage = require('./LocalStorage');
const CloudStorageStub = require('./CloudStorageStub');

function getStorageProvider() {
  const config = getEnv();
  if (config.UPLOAD_PROVIDER === 'local') {
    return new LocalStorage(config.UPLOAD_DIRECTORY);
  }
  return new CloudStorageStub(config.UPLOAD_PROVIDER);
}

module.exports = {
  getStorageProvider,
  LocalStorage,
  CloudStorageStub,
};
