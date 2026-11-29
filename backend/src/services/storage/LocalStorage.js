const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { badRequestError } = require('../../utils/errors');

/**
 * Local filesystem storage provider implementing the storage contract:
 * put(key, buffer, contentType), getStream(key), delete(key), publicUrl(publicKey)
 */
class LocalStorage {
  constructor(baseDirectory) {
    this.baseDir = path.resolve(baseDirectory);
  }

  resolveSafePath(key) {
    if (!key || typeof key !== 'string' || key.includes('\0') || key.includes('..')) {
      throw badRequestError('INVALID_STORAGE_KEY', 'Invalid storage key');
    }
    const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    const baseWithSep = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : `${this.baseDir}${path.sep}`;

    if (fullPath !== this.baseDir && !fullPath.startsWith(baseWithSep)) {
      throw badRequestError('PATH_TRAVERSAL_REJECTED', 'Invalid storage path');
    }
    return fullPath;
  }

  async put(key, buffer) {
    const targetPath = this.resolveSafePath(key);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, buffer);
    return { key };
  }

  async getStream(key) {
    const targetPath = this.resolveSafePath(key);
    await fsp.access(targetPath, fs.constants.R_OK);
    return fs.createReadStream(targetPath);
  }

  async delete(key) {
    const targetPath = this.resolveSafePath(key);
    await fsp.rm(targetPath, { force: true });
  }

  publicUrl(publicKey) {
    const filename = path.basename(publicKey);
    return `/api/v1/evidence/public/${encodeURIComponent(filename)}`;
  }
}

module.exports = LocalStorage;
