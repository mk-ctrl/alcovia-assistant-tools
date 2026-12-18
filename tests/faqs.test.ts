import { expect, test } from 'vitest'
import faqs from '../data/faqs.json' with { type: 'json' }
import { client } from './client.js'

const t = client()
const search = async (query: string, id = 'ST001') => (await t.call('search_faqs', id, { query })).data.results
const faqIds = (results: { faq_id: string }[]) => results.map(r => r.faq_id)

test('each question resolves to its newest version only', async () => {
  for (const faq of faqs) {
    const newest = faqs.filter(f => f.question === faq.question).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
    expect(faqIds(await search(faq.question, 'C01')), faq.faq_id).toEqual([newest.faq_id])
  }
})

test('the older 24-hour rule (F002) and 30-day refund (F003) never come back', async () => {
  for (const query of ['reschedule notice', 'how do I reschedule a session', 'refund', 'what is the refund policy']) {
    expect(faqIds(await search(query))).not.toContain('F002')
    expect(faqIds(await search(query))).not.toContain('F003')
  }
})

test.each([
  ['REFUND please', 'F018'], ['can I postpone my meeting?', 'F017'], ['mentor session length', 'F004'],
  ['winter holiday dates', 'F016'], ['pay using UPI?', 'F014'], ['sibling discount', 'F015'],
  ['How to switch mentor?', 'F010'], ['WhatsApp support hours', 'F022'], ['student privacy', 'F019'],
  ['Can I change my session timing?', 'F017'], ['How long do I have to get a refund?', 'F018'],
  ['Can my second child get a discount?', 'F015'], ['What is Alcovia?', 'F001']
])('%s finds %s first', async (query, id) => {
  expect((await search(query))[0].faq_id).toBe(id)
})

test.each([
  ['can I get my money back', 'F018'], ['if we leave after a week do we get refunded', 'F018'],
  ['where do I get the app', 'F008'], ['how do I install alcovia on my phone', 'F008'],
  ['what exactly is alcovia', 'F001'], ['how long do the one on one calls last', 'F004'],
  ['I was a no-show yesterday, does that count', 'F005'], ['where do I chat with my coach in the app', 'F006'],
  ['will I get updates on how my kid is doing', 'F007'], ['which weekends should I keep free for workshops', 'F009'],
  ['is it possible to swap mentors', 'F010'], ['we’re travelling for a month, can we put things on hold', 'F011'],
  ['what goes into the personal plan', 'F012'], ['how do you measure my child’s improvement', 'F013'],
  ['do you take credit cards', 'F014'], ['I want to enrol my second kid too, is it cheaper', 'F015'],
  ['do you shut down for christmas holidays', 'F016'], ['my son has a test on thursday, can we push his mentor meeting', 'F017'],
  ['who can see my child’s information', 'F019'], ['is the helpline available in the evening', 'F022'],
  ['does my son get some proof of completion', 'F023'], ['can you help me apply to colleges', 'F024']
])('everyday wording %s finds %s first', async (query, id) => {
  expect(faqIds(await search(query, 'P001'))[0]).toBe(id)
})

test.each([
  ['what’s the turnaround time for escalated issues', 'F021'],
  ['what’s the max renewal discount I can give without asking', 'F020']
])('a coach asking %s finds %s', async (query, id) => {
  expect(faqIds(await search(query, 'C01'))).toEqual([id])
})

test.each([
  'how much does the programme cost', 'can I cancel in the middle of the year and stop paying the remaining instalments',
  'what qualifications do the mentors have', 'is there a free trial session before we sign up',
  'do you offer scholarships or financial aid', 'can I get a GST invoice for the fees'
])('no FAQ covers %s, so none is returned', async query => {
  expect(await search(query, 'P001')).toEqual([])
})

test.each(['ST003', 'P003'])('internal FAQs stay hidden from %s', async id => {
  expect(await search('retention discount', id)).toEqual([])
  expect(await search('escalation SLA', id)).toEqual([])
  expect(await search('How much discount can a coach offer?', id)).toEqual([])
})

test('a coach can find the internal discount policy in ordinary words', async () => {
  expect((await search('What discount can a coach offer?', 'C02'))[0].faq_id).toBe('F020')
})

test.each(['World Cup', '???', 'what colour is my mentor’s car?', 'how long is a football match?', 'can I change my password?'])('no answer is invented for %s', async query => {
  expect(await search(query)).toEqual([])
})

test('results carry the updated date and no internal fields', async () => {
  const [result] = await search('refund')
  expect(Object.keys(result).sort()).toEqual(['answer', 'faq_id', 'question', 'updated_at'])
})

test('an unknown caller cannot search FAQs', async () => {
  const { body } = await t.post('search_faqs', { caller_id: 'ST999', role: 'teen', args: { query: 'refund' } })
  expect(body.error.code).toBe('forbidden')
})
