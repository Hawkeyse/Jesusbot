(function (root, factory) {
  const prayer = factory();
  if (typeof module === 'object' && module.exports) module.exports = prayer;
  else root.SalvationPrayer = prayer;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function isSentenceRecognized(sentence, transcript) {
    const normalize = value => value.toLocaleLowerCase().match(/[a-z0-9']+/g) || [];
    const expected = normalize(sentence).filter(word => word.length > 2);
    const heard = new Set(normalize(transcript));
    if (!expected.length || !heard.size) return false;

    const matched = expected.reduce((count, word) => count + Number(heard.has(word)), 0);
    return matched / expected.length >= 0.65;
  }

  return Object.freeze({ isSentenceRecognized });
});
