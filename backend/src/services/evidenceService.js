const crypto = require('crypto');
const sharp = require('sharp');
const exifr = require('exifr');
const { getEnv } = require('../config/environment');
const { Evidence, EVIDENCE_TYPES } = require('../models/Evidence');
const { Report } = require('../models/Report');
const { getStorageProvider } = require('./storage');
const { hasScope } = require('../middleware/authorize');
const credibilityService = require('./credibilityService');
const { recordAudit } = require('./auditService');
const {
  badRequestError,
  forbiddenError,
  notFoundError,
} = require('../utils/errors');

const MAX_EVIDENCE_PER_REPORT = 10;
const UPLOADER_DELETE_WINDOW_MS = 10 * 60 * 1000;
const DHASH_DUPLICATE_MAX_DISTANCE = 4;

const FORMAT_INFO = {
  jpeg: { contentType: 'image/jpeg', ext: 'jpg' },
  png: { contentType: 'image/png', ext: 'png' },
  webp: { contentType: 'image/webp', ext: 'webp' },
};

/**
 * Verifies real image format strictly from file magic bytes, ignoring
 * client-supplied filename extensions and MIME headers.
 */
function detectMagicBytesFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * Computes a 64-bit difference hash (dHash) returned as a 16-char hex string.
 */
async function computeDHash(buffer) {
  const { data } = await sharp(buffer)
    .grayscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

function hammingDistanceHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i += 1) {
    let x = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

async function sanitizeAndStripMetadata(buffer, format) {
  // .rotate() applies EXIF orientation first; omitting .withMetadata() strips all EXIF/GPS/XMP.
  let pipeline = sharp(buffer).rotate();
  if (format === 'jpeg') {
    pipeline = pipeline.jpeg({ quality: 88 });
  } else if (format === 'png') {
    pipeline = pipeline.png();
  } else {
    pipeline = pipeline.webp({ quality: 88 });
  }
  const sanitisedBuffer = await pipeline.toBuffer();

  let exifAfter = null;
  try {
    exifAfter = await exifr.parse(sanitisedBuffer);
  } catch (_err) {
    exifAfter = null;
  }
  const metadataStripped =
    !exifAfter || Object.keys(exifAfter).length === 0;

  return { sanitisedBuffer, metadataStripped };
}

function assertUploadAuthorized(user, report, evidenceType) {
  if (!EVIDENCE_TYPES.includes(evidenceType)) {
    throw badRequestError('INVALID_EVIDENCE_TYPE', 'Invalid evidenceType');
  }

  if (user.role === 'stakeholder') {
    if (evidenceType !== 'OTHER') {
      throw forbiddenError('Stakeholders may upload OTHER-type evidence only');
    }
    return;
  }

  if (user.role === 'user') {
    if (evidenceType === 'AFTER') {
      throw forbiddenError('Citizens cannot upload AFTER evidence');
    }
    if (!report.createdBy || String(report.createdBy) !== String(user.id)) {
      throw forbiddenError('Only the original reporter may upload evidence for this issue');
    }
    return;
  }

  if (user.role === 'authority') {
    if (user.authorityLevel === 'moderator') return;
    if (
      ['ward_officer', 'department_head', 'commissioner'].includes(
        user.authorityLevel
      ) &&
      hasScope(user, { areaId: report.areaId, department: report.category })
    ) {
      return;
    }
  }

  throw forbiddenError('Not authorized to upload evidence for this report');
}

function serializeEvidence(doc, storage) {
  const obj = doc.toObject ? doc.toObject() : doc;
  return {
    id: String(obj._id),
    reportId: String(obj.reportId),
    evidenceType: obj.evidenceType,
    contentType: obj.contentType,
    fileSize: obj.fileSize,
    publicUrl: storage.publicUrl(obj.publicKey),
    checks: {
      validType: Boolean(obj.checks?.validType),
      sizeOk: Boolean(obj.checks?.sizeOk),
      metadataStripped: Boolean(obj.checks?.metadataStripped),
      duplicateOfEvidenceId: obj.checks?.duplicateOfEvidenceId
        ? String(obj.checks.duplicateOfEvidenceId)
        : null,
    },
    createdAt: obj.createdAt,
  };
}

async function uploadEvidence({ reportId, user, file, evidenceType, ip = null }) {
  if (!file || !file.buffer) {
    throw badRequestError('FILE_REQUIRED', 'Image file is required');
  }

  if (
    !file.originalname ||
    file.originalname.includes('..') ||
    file.originalname.includes('/') ||
    file.originalname.includes('\\') ||
    file.originalname.includes('\0')
  ) {
    throw badRequestError('INVALID_FILENAME', 'Invalid or unsafe filename');
  }

  const report = await Report.findById(reportId);
  if (!report) throw notFoundError('Report not found');

  assertUploadAuthorized(user, report, evidenceType);

  const activeCount = await Evidence.countDocuments({
    reportId: report._id,
    isDeleted: false,
  });
  if (activeCount >= MAX_EVIDENCE_PER_REPORT) {
    throw badRequestError(
      'EVIDENCE_LIMIT_REACHED',
      `A maximum of ${MAX_EVIDENCE_PER_REPORT} evidence files is allowed per report`
    );
  }

  const config = getEnv();
  const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes || file.buffer.length > maxBytes) {
    throw badRequestError(
      'FILE_TOO_LARGE',
      `File exceeds maximum size of ${config.MAX_UPLOAD_MB} MB`
    );
  }

  const detectedFormat = detectMagicBytesFormat(file.buffer);
  if (!detectedFormat || !FORMAT_INFO[detectedFormat]) {
    throw badRequestError(
      'UNSUPPORTED_FILE_TYPE',
      'Only valid JPEG, PNG, and WebP images are accepted'
    );
  }

  let metadata;
  try {
    metadata = await sharp(file.buffer).metadata();
  } catch (_err) {
    throw badRequestError('CORRUPT_IMAGE', 'Unable to decode image content');
  }

  if (!metadata || metadata.format !== detectedFormat) {
    throw badRequestError(
      'UNSUPPORTED_FILE_TYPE',
      'Image content does not match a valid JPEG, PNG, or WebP file'
    );
  }

  const { contentType, ext } = FORMAT_INFO[detectedFormat];
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const perceptualHash = await computeDHash(file.buffer);

  // Recycled photo check against non-deleted evidence on OTHER reports
  let duplicateOfEvidenceId = null;
  const exactMatch = await Evidence.findOne({
    reportId: { $ne: report._id },
    isDeleted: false,
    sha256,
  })
    .select('_id')
    .lean();

  if (exactMatch) {
    duplicateOfEvidenceId = exactMatch._id;
  } else {
    const otherEvidence = await Evidence.find({
      reportId: { $ne: report._id },
      isDeleted: false,
    })
      .select('_id perceptualHash')
      .limit(200)
      .lean();
    for (const candidate of otherEvidence) {
      if (
        hammingDistanceHex(perceptualHash, candidate.perceptualHash) <=
        DHASH_DUPLICATE_MAX_DISTANCE
      ) {
        duplicateOfEvidenceId = candidate._id;
        break;
      }
    }
  }

  const { sanitisedBuffer, metadataStripped } = await sanitizeAndStripMetadata(
    file.buffer,
    detectedFormat
  );

  const storage = getStorageProvider();
  const idToken = crypto.randomUUID();
  const storageKey = `private/${idToken}.${ext}`;
  const publicKey = `public/${idToken}.${ext}`;

  await storage.put(storageKey, file.buffer, contentType);
  await storage.put(publicKey, sanitisedBuffer, contentType);

  const evidenceDoc = await Evidence.create({
    reportId: report._id,
    uploadedBy: user.id,
    storageKey,
    publicKey,
    contentType,
    fileSize: sanitisedBuffer.length,
    sha256,
    perceptualHash,
    evidenceType,
    checks: {
      validType: true,
      sizeOk: true,
      metadataStripped,
      duplicateOfEvidenceId,
    },
  });

  await recordAudit({
    actorId: user.id,
    action: 'EVIDENCE_UPLOADED',
    targetType: 'Evidence',
    targetId: evidenceDoc._id,
    after: {
      reportId: String(report._id),
      evidenceType,
      duplicateOfEvidenceId: duplicateOfEvidenceId
        ? String(duplicateOfEvidenceId)
        : null,
    },
    ip,
  });

  // Update report credibility E input immediately
  await credibilityService.recalculateCredibility(report._id);

  return serializeEvidence(evidenceDoc, storage);
}

async function listReportEvidence(reportId) {
  const exists = await Report.exists({ _id: reportId });
  if (!exists) throw notFoundError('Report not found');

  const storage = getStorageProvider();
  const docs = await Evidence.find({ reportId, isDeleted: false })
    .sort({ createdAt: 1 })
    .lean();

  return docs.map((d) => serializeEvidence(d, storage));
}

async function getPublicEvidenceFile(filename) {
  if (!/^[a-fA-F0-9-]+\.(jpg|png|webp)$/.test(filename)) {
    throw badRequestError('INVALID_FILENAME', 'Invalid evidence file name');
  }

  const publicKey = `public/${filename}`;
  const doc = await Evidence.findOne({ publicKey, isDeleted: false }).lean();
  if (!doc) {
    throw notFoundError('Evidence file not found');
  }

  const storage = getStorageProvider();
  const stream = await storage.getStream(publicKey);
  return { stream, contentType: doc.contentType };
}

async function getOriginalEvidenceFile(evidenceId, user) {
  const doc = await Evidence.findById(evidenceId).lean();
  if (!doc) throw notFoundError('Evidence not found');

  const report = await Report.findById(doc.reportId).lean();
  if (!report) throw notFoundError('Report not found');

  const isUploader = String(doc.uploadedBy) === String(user.id);
  const isModerator =
    user.role === 'authority' && user.authorityLevel === 'moderator';
  const isScopedAuthority =
    user.role === 'authority' &&
    ['ward_officer', 'department_head', 'commissioner'].includes(
      user.authorityLevel
    ) &&
    hasScope(user, { areaId: report.areaId, department: report.category });

  if (!isUploader && !isModerator && !isScopedAuthority) {
    throw forbiddenError('Not authorized to access original evidence file');
  }

  const storage = getStorageProvider();
  const stream = await storage.getStream(doc.storageKey);
  return { stream, contentType: doc.contentType };
}

async function softDeleteEvidence(evidenceId, user, ip = null) {
  const doc = await Evidence.findById(evidenceId);
  if (!doc) throw notFoundError('Evidence not found');

  const isModerator =
    user.role === 'authority' && user.authorityLevel === 'moderator';
  const isUploader = String(doc.uploadedBy) === String(user.id);
  const ageMs = Date.now() - new Date(doc.createdAt).getTime();

  if (!isModerator && !(isUploader && ageMs <= UPLOADER_DELETE_WINDOW_MS)) {
    throw forbiddenError(
      'Evidence can only be deleted by the uploader within 10 minutes or by a moderator'
    );
  }

  if (!doc.isDeleted) {
    doc.isDeleted = true;
    doc.deletedAt = new Date();
    doc.deletedBy = user.id;
    await doc.save();

    await recordAudit({
      actorId: user.id,
      action: 'EVIDENCE_SOFT_DELETED',
      targetType: 'Evidence',
      targetId: doc._id,
      before: { isDeleted: false },
      after: { isDeleted: true, reportId: String(doc.reportId) },
      ip,
    });

    await credibilityService.recalculateCredibility(doc.reportId);
  }

  return {
    id: String(doc._id),
    isDeleted: doc.isDeleted,
    deletedAt: doc.deletedAt,
  };
}

module.exports = {
  MAX_EVIDENCE_PER_REPORT,
  detectMagicBytesFormat,
  computeDHash,
  hammingDistanceHex,
  uploadEvidence,
  listReportEvidence,
  getPublicEvidenceFile,
  getOriginalEvidenceFile,
  softDeleteEvidence,
};
