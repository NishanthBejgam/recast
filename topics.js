/* ReCast - which Threads topic a post belongs to.
   A Threads post carries ONE topic, much like picking a subreddit. Each topic
   below lists the words that point to it and how strongly; words in the headline
   count double, and the highest total wins. Nothing found = the first topic.
   To teach it a new card, bank or hotel, add the word to the right line. */
(function (root) {
  'use strict';
  const TOPICS = [
    { name: 'Credit Cards India', words: [
      [4, 'credit[ -]?cards?|lifetime free|ltf|annual fee|joining fee|renewal fee|fee waiver|add-?on card|co-?brand(?:ed)?|welcome (?:benefit|bonus|offer)|milestone (?:benefit|spend)s?|card (?:apply|approved|upgrade|review|launch)|mcc|descriptors?|mitc'],
      [3, 'infinia|diners(?: club)?|regalia|millennia|biz ?black|tata neu|swiggy hdfc|pixel (?:play|card)|magnus|atlas|olympus|axis ace|flipkart axis|airtel axis|cashback sbi|sbi cashback|simplyclick|aurum|phonepe sbi|amazon pay icici|emeralde?|sapphiro|coral|times black|hsbc (?:live\\+?|premier|travelone|platinum)|amex|american express|platinum travel|mrcc|scapia|kiwi|idfc (?:first )?(?:wealth|select|millennia|mayura|ashva)|indusind (?:legend|pinnacle|avios)|au (?:zenith|lit|altura|ixigo)|yes bank|rbl|onecard|rupay|mastercard|visa (?:infinite|signature)'],
      [2, 'cards?|hdfc|icici|axis|sbi|hsbc|kotak|idfc|indusind|federal bank|bobcard|pnb|cashback|smartbuy|gyftr|gift ?cards?|e-?gift|vouchers?|amazon pay|instant discount|no[ -]cost emi|bank offer|reward rate|forex markup|dcc'],
    ] },
    { name: 'Travel Threads', words: [
      [4, 'free night(?: award)?s?|business class|first class|economy class|room upgrade|suite|check(?:ed)?[ -]?in|hotel stay|night stay|my stay|stayed (?:at|in)|flew|itinerary|boarding'],
      [3, 'hotels?|resorts?|flights?|airports?|airlines?|lounges?|air india|indigo|vistara|emirates|singapore airlines|qatar airways|etihad|cathay|visa (?:on arrival|free|application)|passport|vacation|holiday trip'],
      [2, 'marriott|hilton|hyatt|accor|ihg|wyndham|radisson|taj|itc|oberoi|leela|westin|sheraton|ritz[ -]carlton|st\\.? regis|trip|travel(?:l?ing)?|stay|nights?|priority pass|dreamfolks|makemytrip|cleartrip|booking\\.com|agoda'],
    ] },
    { name: 'Points and miles', words: [
      [5, 'transfer (?:bonus|partners?|ratio)|(?:points?|miles) transfers?|transfer (?:your |my |the )?(?:[a-z]+ ){0,4}(?:points|miles)|points? devaluation|devaluation of (?:points|miles)|conversion (?:ratio|bonus)|buy (?:points|miles)|(?:points|miles) sale|award chart|sweet spot|cents? per point|paise per point|bonus (?:points|miles|avios)'],
      [4, 'air ?miles|edge miles|edge rewards?|avios|krisflyer|maharaja (?:club|points)|flying returns|bluchip|membership rewards|bonvoy points|hilton honors|world of hyatt|accor (?:points|all)|flying blue|asia miles|miles (?:&|and) more|frequent flyer'],
      [2, 'points|miles|devaluation|devalued|redeem(?:ed|ing)?|redemptions?|loyalty|transfer|status match|elite status'],
    ] },
    { name: 'Personal Finance India', words: [
      [4, 'ipo|gmp|allotment|mutual funds?|sip|fixed deposits?|fd rates?|savings account|salary account|current account|income tax|itr|tax sav(?:ing|er)s?|insurance|term plan|nps|ppf|epf|home loan|personal loan|loans?|cibil|credit score|sovereign gold|repo rate|inflation'],
      [3, 'rbi|npci|upi|neft|imps|kyc|demat|stocks?|sensex|nifty|gold (?:rate|price|coins?|bars?)|22k|24k|budget|scam|fraud|phishing'],
      [1, 'bank|banking|account|interest|savings?|invest(?:ing|ment)?s?|money'],
    ] },
  ].map((t) => ({ name: t.name, words: t.words.map(([w, re]) => [w, new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, 'giu')]) }));

  // Links and hashtag marks are not words of the post; "#CreditCards" still counts as "Credit Cards".
  const clean = (s) => String(s || '').normalize('NFKC').replace(/https?:\/\/\S+/gi, ' ')
    .replace(/#([\p{L}\p{N}_]+)/gu, (m, w) => w.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));
  // Each different word counts once, so repeating "points" six times does not outvote the rest.
  function total(topic, text) {
    let n = 0;
    for (const [w, re] of topic.words) n += w * new Set((text.match(re) || []).map((m) => m.toLowerCase().replace(/s$/, ''))).size;
    return n;
  }
  function score(headline, text) {
    const h = clean(headline), all = clean(text);
    return TOPICS.map((t) => ({ name: t.name, points: total(t, all) + total(t, h) }));
  }
  function choose(headline, text) {
    return score(headline, text).reduce((best, t) => (t.points > best.points ? t : best)).name;
  }
  const api = { names: TOPICS.map((t) => t.name), choose, score };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RCTopics = api;
})(typeof self !== 'undefined' ? self : this);
