const slaConfig = require('../../config/slaConfig');

/**
 * Email delivery stays behind a provider interface and flag, off by default.
 * In-app notifications are primary; external SMTP/API delivery is post-MVP.
 */
class EmailProviderStub {
  async sendEmail({ to, subject }) {
    if (!slaConfig.EMAIL_DELIVERY_ENABLED) {
      return { delivered: false, reason: 'EMAIL_DELIVERY_DISABLED' };
    }
    throw new Error(`Email provider not configured for ${to} (${subject})`);
  }
}

module.exports = new EmailProviderStub();
