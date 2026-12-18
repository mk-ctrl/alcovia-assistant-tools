import faqs from '../data/faqs.json' with { type: 'json' }
import { normalize, now, type Caller } from './domain.js'

// A few domain phrases cover short paraphrases that share no words with a question.
const phrases: Record<string, string> = {
  F001: 'eligibility ages age overview joining programme program alcovia',
  F004: 'duration length minutes long',
  F005: 'miss absence absent missed misses skip skipped',
  F006: 'contact reach message reply',
  F007: 'reports report monthly frequency',
  F008: 'download install link',
  F009: 'workshop workshops',
  F010: 'switch replace different change',
  F011: 'pause paused suspend freeze exams',
  F012: 'roadmap milestones goals',
  F013: 'track tracking tracked',
  F014: 'payment payments pay methods upi instalments installments',
  F015: 'sibling siblings',
  F016: 'winter holidays holiday break vacation',
  F017: 'reschedule rescheduling rescheduled move moving postpone notice limit',
  F018: 'refund refunds refundable reimbursement',
  F019: 'privacy data protected protection confidential',
  F020: 'retention renewal approval',
  F021: 'escalation escalations sla',
  F022: 'support hours whatsapp',
  F023: 'certificate certificates certification',
  F024: 'university college application applications admissions'
}
const stop = new Set('a an the and or to in of it for from on my our your i you me we do does can could is are be get have how what who when where which much many there if this that about tell please will with at any'.split(' '))
function words(text: string) {
  return new Set(normalize(text).match(/[a-z0-9]+/g)?.filter(w => !stop.has(w)) ?? [])
}

// Disambiguate broad words before ranking. "Change" alone is not a request
// about switching mentors, and "how long" might refer to an unrelated topic.
function intent(text: string) {
  const terms = words(text)
  const any = (...keys: string[]) => keys.some(key => terms.has(key))
  if (any('session','sessions','booking','appointment','slot','timing','timings') &&
      any('change','shift','move','moving','different')) {
    terms.delete('change')
    terms.delete('different')
    terms.add('reschedule')
  }
  if (any('discount','discounts') && any('coach','coaches','offer','renewal')) terms.add('retention')
  if (any('discount','discounts') && any('second','children','family','child')) terms.add('sibling')
  if (any('whatsapp') && any('download','link','app')) terms.delete('whatsapp')
  if (!any('session','sessions','mentoring','mentor','check','appointment','1on1','duration')) {
    terms.delete('long')
    terms.delete('minutes')
    terms.delete('length')
  }
  if (!any('mentor','mentors')) {
    for (const term of ['change','different','replace','switch']) terms.delete(term)
  }
  if (terms.size > 1 && !any('age','ages','overview','eligibility','joining')) {
    for (const term of ['program','programme','alcovia']) terms.delete(term)
  }
  return terms
}

function rank(query: Set<string>, faq: typeof faqs[number]) {
  const question = words(faq.question)
  const answer = words(faq.answer)
  const topics = words(phrases[faq.faq_id] ?? '')
  let topical = 0, score = 0
  for (const term of query) {
    if (topics.has(term)) topical++
    score += question.has(term) ? 3 : answer.has(term) ? 1 : 0
  }
  // A generic overlap such as "session" or "mentor" cannot establish intent.
  return topical ? 6 * topical + score : 0
}

export function searchFaqs(role: Caller['role'], query: string) {
  const latest = new Map<string, typeof faqs[number]>()
  for (const faq of faqs) {
    if (faq.audience !== 'all' && !(role === 'coach' && faq.audience === 'internal')) continue
    if (faq.updated_at > now.toISODate()!) continue
    const key = normalize(faq.question)
    if (!latest.has(key) || latest.get(key)!.updated_at < faq.updated_at) latest.set(key, faq)
  }
  const terms = intent(query)
  const ranked = [...latest.values()].map(faq => ({
    faq, score: normalize(query).replace(/\?$/, '') === normalize(faq.question).replace(/\?$/, '')
      ? 100 : rank(terms, faq)
  })).sort((a, b) => b.score - a.score)
  const best = ranked[0]?.score ?? 0
  return ranked.filter(r => r.score > 0 && r.score === best)
    .map(({ faq: { faq_id, question, answer, updated_at } }) => ({ faq_id, question, answer, updated_at }))
}
