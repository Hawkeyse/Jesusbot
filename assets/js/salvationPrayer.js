(function (root, factory) {
  const prayer = factory();
  if (typeof module === 'object' && module.exports) module.exports = prayer;
  else root.SalvationPrayer = prayer;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const fallbackSteps = Object.freeze([
    Object.freeze({ title: 'Coming to God', sentence: 'Heavenly Father, I come honestly, trusting Your mercy; Your Word reminds me You welcome those who draw near (Hebrews 4:16).' }),
    Object.freeze({ title: 'Trusting Jesus', sentence: 'I believe Jesus died for my sins and rose again, as the gospel teaches (1 Corinthians 15:3–4).' }),
    Object.freeze({ title: 'Turning to God', sentence: 'I turn from sin and ask Your forgiveness, trusting Your promise that anyone in Christ is made new (2 Corinthians 5:17).' }),
    Object.freeze({ title: 'Surrendering My Life', sentence: 'Jesus, I surrender my plans and choose to follow You daily, as You taught Your disciples (Luke 9:23).' }),
    Object.freeze({ title: 'Asking for Strength', sentence: 'When I need wisdom, help me ask You with faith, as James 1:5 encourages.' }),
    Object.freeze({ title: 'Following Jesus', sentence: 'Teach me to love others as You loved us, so people may recognize I follow You (John 13:34–35).' }),
    Object.freeze({ title: 'Living a New Life', sentence: 'When I feel afraid or uncertain, remind me You are with me and will strengthen me (Isaiah 41:10).' }),
    Object.freeze({ title: 'Giving Thanks', sentence: 'Thank You for Your grace; nothing can separate us from Your love in Christ Jesus (Romans 8:38–39).' })
  ]);
  const fallbackPrayerForYou = 'May the hope of Romans 15:13 fill you with peace as you trust God, and may the Holy Spirit strengthen you to keep growing. May Jesus remind you that nothing can separate you from God’s love (Romans 8:38–39), and guide you toward caring people who can walk beside you.';

  function isSentenceRecognized(sentence, transcript) {
    const normalize = value => value.toLocaleLowerCase().match(/[a-z0-9']+/g) || [];
    const expected = normalize(sentence).filter(word => word.length > 2);
    const heard = new Set(normalize(transcript));
    if (!expected.length || !heard.size) return false;

    const matched = expected.reduce((count, word) => count + Number(heard.has(word)), 0);
    return matched / expected.length >= 0.65;
  }

  function getFallbackPrayer() {
    return {
      steps: fallbackSteps.map(step => ({ ...step })),
      prayerForYou: fallbackPrayerForYou
    };
  }

  return Object.freeze({ getFallbackPrayer, isSentenceRecognized });
});
