function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function trigrams(text) {
  const clean = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (clean.length < 3) return clean ? [clean] : [];
  const grams = [];
  for (let i = 0; i <= clean.length - 3; i += 1) {
    grams.push(clean.slice(i, i + 3));
  }
  return grams;
}

function jaccard(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function computeTextSimilarity(textA, textB) {
  const tokenSim = jaccard(new Set(tokenize(textA)), new Set(tokenize(textB)));
  const trigramSim = jaccard(new Set(trigrams(textA)), new Set(trigrams(textB)));
  return Number((0.6 * tokenSim + 0.4 * trigramSim).toFixed(4));
}

module.exports = {
  tokenize,
  trigrams,
  computeTextSimilarity,
};
