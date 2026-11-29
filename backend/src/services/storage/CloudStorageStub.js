/**
 * Clearly marked stub for cloud object storage (S3 or Cloudinary).
 * Implement in post-MVP phase without changing controllers.
 */
class CloudStorageStub {
  constructor(providerName) {
    this.providerName = providerName;
  }

  async put() {
    throw new Error(`Cloud storage provider "${this.providerName}" is not configured`);
  }

  async getStream() {
    throw new Error(`Cloud storage provider "${this.providerName}" is not configured`);
  }

  async delete() {
    throw new Error(`Cloud storage provider "${this.providerName}" is not configured`);
  }

  publicUrl() {
    throw new Error(`Cloud storage provider "${this.providerName}" is not configured`);
  }
}

module.exports = CloudStorageStub;
