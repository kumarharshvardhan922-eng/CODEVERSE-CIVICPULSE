/**
 * Rounds a coordinate to 2 decimal places (~1.1 km precision) so public API
 * responses never leak exact reporter coordinates.
 */
function roundApproximateCoordinate(value) {
  return Math.round(value * 100) / 100;
}

function serializeArea(areaDoc) {
  if (!areaDoc) return null;
  const obj = areaDoc.toObject ? areaDoc.toObject() : areaDoc;
  return {
    id: String(obj._id),
    name: obj.name,
    city: obj.city,
    wardNumber: obj.wardNumber,
    boundary: obj.boundary && obj.boundary.coordinates ? obj.boundary : null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

function serializeReport(reportDoc) {
  const obj = reportDoc.toObject ? reportDoc.toObject() : reportDoc;

  const isPopulatedArea =
    obj.areaId && typeof obj.areaId === 'object' && obj.areaId._id;

  const areaId = isPopulatedArea ? String(obj.areaId._id) : String(obj.areaId);
  const area = isPopulatedArea
    ? {
        id: String(obj.areaId._id),
        name: obj.areaId.name,
        city: obj.areaId.city,
        wardNumber: obj.areaId.wardNumber,
      }
    : undefined;

  let approximateLocation = null;
  if (
    obj.location &&
    Array.isArray(obj.location.coordinates) &&
    obj.location.coordinates.length === 2
  ) {
    approximateLocation = {
      type: 'Point',
      coordinates: [
        roundApproximateCoordinate(obj.location.coordinates[0]),
        roundApproximateCoordinate(obj.location.coordinates[1]),
      ],
      precision: 'approximate',
    };
  }

  const isPopulatedCreator =
    obj.createdBy && typeof obj.createdBy === 'object' && obj.createdBy._id;
  // Public privacy rule: expose display name only, never email, phone, or passwordHash.
  const createdBy = isPopulatedCreator
    ? {
        id: String(obj.createdBy._id),
        displayName: obj.createdBy.name,
      }
    : obj.createdBy
      ? String(obj.createdBy)
      : null;

  return {
    id: String(obj._id),
    title: obj.title,
    description: obj.description,
    category: obj.category,
    areaId,
    ...(area ? { area } : {}),
    createdBy,
    status: obj.status,
    credibility: {
      score: obj.credibility?.score ?? 0,
      state: obj.credibility?.state ?? 'UNREVIEWED',
    },
    resolution: {
      confidence: obj.resolution?.confidence ?? 0,
      mode: obj.resolution?.mode || 'NONE',
      attemptNumber: obj.resolution?.attemptNumber ?? 0,
      proposedAt: obj.resolution?.proposedAt || null,
      verifiedBy: Array.isArray(obj.resolution?.verifiedBy)
        ? obj.resolution.verifiedBy.map(String)
        : [],
      previousAttemptsCount: Array.isArray(obj.resolution?.previousAttempts)
        ? obj.resolution.previousAttempts.length
        : 0,
    },
    engagement: {
      supportCount: obj.engagement?.supportCount ?? 0,
      commentCount: obj.engagement?.commentCount ?? 0,
      shareCount: obj.engagement?.shareCount ?? 0,
    },
    antiBrigading: {
      burstFlagged: Boolean(obj.antiBrigading?.burstFlagged),
    },
    mergedInto: obj.mergedInto ? String(obj.mergedInto) : null,
    endorsements: Array.isArray(obj.endorsements)
      ? obj.endorsements.map((e) => ({
          organizationName: e.organizationName,
          organizationType: e.organizationType || 'Organisation',
          note: e.note || '',
          createdAt: e.createdAt,
        }))
      : [],
    ...(obj._rankingMetrics
      ? {
          ranking: {
            prominence: obj._rankingMetrics.prominence,
            score: Number(obj._rankingMetrics.ranking.toFixed(6)),
          },
        }
      : {}),
    approximateLocation,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

module.exports = {
  roundApproximateCoordinate,
  serializeArea,
  serializeReport,
};
