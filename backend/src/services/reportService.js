const mongoose = require('mongoose');
const Area = require('../models/Area');
const { Report } = require('../models/Report');
const rankingService = require('./rankingService');
const moderationService = require('./moderationService');
const { badRequestError, notFoundError } = require('../utils/errors');
const { serializeReport } = require('../utils/serializers');

/**
 * Creates a new civic issue report.
 * Server-owned fields (status, credibility, resolution, engagement, createdBy)
 * are always initialized on the server regardless of what the client sends.
 */
async function createReport(input, actorUserId) {
  const areaExists = await Area.exists({ _id: input.areaId });
  if (!areaExists) {
    throw badRequestError('INVALID_AREA', 'The specified areaId does not exist');
  }

  const reportData = {
    title: input.title,
    description: input.description,
    category: input.category,
    areaId: input.areaId,
    createdBy: actorUserId || null,
    status: 'REPORTED',
    credibility: {
      score: 0,
      state: 'UNREVIEWED',
    },
    resolution: {
      confidence: 0,
      verifiedBy: [],
    },
    engagement: {
      supportCount: 0,
      commentCount: 0,
      shareCount: 0,
    },
  };

  if (input.location) {
    reportData.location = {
      type: 'Point',
      coordinates: input.location.coordinates,
    };
  }

  const suggestedDuplicates = await moderationService.findPotentialDuplicates({
    areaId: input.areaId,
    category: input.category,
    title: input.title,
    description: input.description,
  });

  const created = await Report.create(reportData);
  await created.populate('areaId', 'name city wardNumber');
  await created.populate('createdBy', 'name');

  const serialized = serializeReport(created);
  serialized.suggestedDuplicates = suggestedDuplicates;
  return serialized;
}

/**
 * Lists reports for the locality feed with filtering, server-side sorting, and pagination.
 * Returns approximate coordinates only.
 */
async function listReports({
  areaId,
  category,
  sort = 'latest',
  limit = 20,
  page = 1,
  cursor,
}) {
  const filter = {
    isHidden: { $ne: true },
    mergedInto: null,
  };
  if (areaId) {
    const areaExists = await Area.exists({ _id: areaId });
    if (!areaExists) {
      throw badRequestError('INVALID_AREA', 'The specified areaId does not exist');
    }
    filter.areaId = areaId;
  }
  if (category) {
    filter.category = category;
  }

  const total = await Report.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  if (sort === 'prominent') {
    const allDocs = await Report.find(filter)
      .populate('areaId', 'name city wardNumber')
      .populate('createdBy', 'name')
      .lean();
    const ranked = rankingService.rankReports(allDocs);
    const start = (page - 1) * limit;
    const paged = ranked.slice(start, start + limit);
    const items = paged.map(serializeReport);
    const hasNextPage = page < totalPages;
    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage,
        nextCursor: null,
      },
    };
  }

  const queryFilter = { ...filter };

  if (cursor) {
    queryFilter._id = { $lt: new mongoose.Types.ObjectId(cursor) };
  }

  const skip = cursor ? 0 : (page - 1) * limit;

  const docs = await Report.find(queryFilter)
    .sort({ createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .populate('areaId', 'name city wardNumber')
    .populate('createdBy', 'name')
    .lean();

  const items = docs.map(serializeReport);
  const lastItem = items[items.length - 1];
  const hasNextPage = cursor ? docs.length === limit : page < totalPages;

  return {
    items,
    pagination: {
      page: cursor ? null : page,
      limit,
      total,
      totalPages,
      hasNextPage,
      nextCursor: hasNextPage && lastItem ? lastItem.id : null,
    },
  };
}

async function getReportById(id) {
  const doc = await Report.findOne({ _id: id, isHidden: { $ne: true } })
    .populate('areaId', 'name city wardNumber')
    .populate('createdBy', 'name')
    .lean();

  if (!doc) {
    throw notFoundError('Report not found');
  }

  return serializeReport(doc);
}

module.exports = {
  createReport,
  listReports,
  getReportById,
};
