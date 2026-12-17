function allowRequest(countInWindow, limit) {
  // BUG: off-by-one allows limit+1
  return countInWindow <= limit;
}
module.exports = { allowRequest };
