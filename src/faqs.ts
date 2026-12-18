import faqs from '../data/faqs.json' with { type: 'json' }
import { normalize, now, type Caller } from './domain.js'

// Words people use for each topic that the FAQ text itself may not contain.
const topics: Record<string, string> = {
  F001: 'alcovia programme program overview explain eligibility age ages joining course signed',
  F004: 'duration length minutes min mins long longer hour hours last',
  F005: 'miss missed absence absent skip skipped show forgot forget',
  F006: 'contact reach message reply touch chat talk',
  F007: 'report reports monthly frequency updates hear told summary',
  F008: 'download install link app store',
  F009: 'workshop workshops saturday group',
  F010: 'switch replace different change swap else assigned',
  F011: 'pause paused suspend freeze exams hold travel travelling stop',
  F012: 'roadmap milestones goals plan personal',
  F013: 'track tracking tracked measure improve improving improvement record records recorded',
  F014: 'payment payments pay methods upi instalments installments card cards credit emi quarterly',
  F015: 'sibling siblings brother brothers sister sisters second both cheaper',
  F016: 'winter holidays holiday break vacation christmas january december closed shut',
  F017: 'reschedule rescheduling move postpone notice push',
  F018: 'refund refunds refundable refunded money',
  F019: 'privacy private data protected protection confidential information info safe access',
  F020: 'retention renewal renew renewing approval sign',
  F021: 'escalation escalations escalated sla turnaround acknowledge complaint',
  F022: 'support hours whatsapp helpline timings open',
  F023: 'certificate certificates certification completion complete finishing proof receive',
  F024: 'university college colleges application applications admissions uni essays apply'
}

// Subjects no FAQ covers. A question about one gets no answer rather than a near miss.
const uncovered = ['cancel', 'cost', 'price', 'scholarship', 'trial', 'invoice', 'qualification']

const stop = new Set('a an the and or to in of it for from on my our your i you me we do does can could is are be get have how what who when where which much many there if this that about tell please will with at any'.split(' '))

// Crude stemming so "refunded", "refunds" and "refund" meet.
function stem(word: string) {
  let w = word.replace(/'s$/, '')
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1)
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3)
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2)
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1)
  return w
}

function words(text: string) {
  return new Set(normalize(text).match(/[a-z0-9']+/g)?.filter(w => !stop.has(w)).map(stem) ?? [])
}

// Broad words only count with the right company. "Change" is about mentors or sessions,
// and "how long" is about a session, not anything else.
function intent(text: string) {
  const terms = words(text)
  const any = (...keys: string[]) => keys.some(key => terms.has(stem(key)))
  const aboutSession = any('session', 'booking', 'appointment', 'slot', 'timing', 'call', 'meeting', 'check')
  if (aboutSession && any('change', 'shift', 'move', 'different') && !any('mentor')) {
    terms.delete(stem('change'))
    terms.delete(stem('different'))
    terms.add(stem('reschedule'))
  }
  if (any('discount') && any('coach', 'offer', 'renewal', 'renew')) terms.add(stem('retention'))
  if (any('discount', 'offer') && any('second', 'children', 'family', 'child', 'two')) terms.add(stem('sibling'))
  if (any('whatsapp') && any('download', 'link', 'app')) terms.delete(stem('whatsapp'))
  if (!aboutSession && !any('mentor', 'mentoring', 'duration', 'one')) {
    for (const term of ['long', 'longer', 'minutes', 'min', 'length', 'hour', 'last']) terms.delete(stem(term))
  }
  if (!any('mentor')) {
    for (const term of ['change', 'different', 'replace', 'switch', 'swap', 'else', 'assigned']) terms.delete(stem(term))
  }
  return terms
}

const indexed = faqs.map(faq => ({
  faq, question: words(faq.question), answer: words(faq.answer), topic: words(topics[faq.faq_id] ?? '')
}))

// The programme's own name appears in many questions, so it only decides when nothing else does.
const weak = new Set(['alcovia', 'programme', 'program'].map(stem))

// A generic overlap such as "session" or "mentor" cannot establish intent: a topic word must match.
function rank(query: Set<string>, entry: typeof indexed[number]) {
  let topical = 0, score = 0
  for (const term of query) {
    if (entry.topic.has(term)) topical += weak.has(term) ? 1 : 6
    score += entry.question.has(term) ? 3 : entry.answer.has(term) ? 1 : 0
  }
  return topical ? topical + score : 0
}

export function searchFaqs(role: Caller['role'], query: string) {
  const latest = new Map<string, typeof indexed[number]>()
  for (const entry of indexed) {
    const { faq } = entry
    if (faq.audience !== 'all' && !(role === 'coach' && faq.audience === 'internal')) continue
    if (faq.updated_at > now.toISODate()!) continue
    const key = normalize(faq.question)
    if (!latest.has(key) || latest.get(key)!.faq.updated_at < faq.updated_at) latest.set(key, entry)
  }
  const terms = intent(query)
  if (uncovered.some(word => terms.has(stem(word)))) return []
  const exact = (text: string) => normalize(text).replace(/\?$/, '')
  const ranked = [...latest.values()].map(entry => ({
    faq: entry.faq, score: exact(query) === exact(entry.faq.question) ? 100 : rank(terms, entry)
  })).sort((a, b) => b.score - a.score)
  const best = ranked[0]?.score ?? 0
  return ranked.filter(r => r.score > 0 && r.score === best)
    .map(({ faq: { faq_id, question, answer, updated_at } }) => ({ faq_id, question, answer, updated_at }))
}
