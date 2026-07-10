function normalise(value) {
  return String(value || '').trim().toLowerCase();
}

function specialtyMatches(staff, productSnapshot) {
  const haystack = `${normalise(productSnapshot.name)} ${normalise(productSnapshot.category)}`;
  return staff.specialties.some((specialty) => {
    const needle = normalise(specialty);
    return needle.length >= 2 && haystack.includes(needle);
  });
}

function scoreCandidate({ staff, activeCount, productSnapshot }) {
  const capacity = Math.max(1, staff.maxActiveOrders || 1);
  const workloadRatio = activeCount / capacity;
  const averageRating = staff.stats?.ratingCount
    ? staff.stats.totalRating / staff.stats.ratingCount
    : 0;
  const specialtyBonus = specialtyMatches(staff, productSnapshot) ? 100 : 0;
  const workloadScore = Math.max(0, (1 - workloadRatio) * 50);
  const ratingScore = averageRating * 3;
  const priorityScore = staff.manualPriority || 0;
  return specialtyBonus + workloadScore + ratingScore + priorityScore;
}

module.exports = { scoreCandidate, specialtyMatches };

