const { test } = require('@playwright/test');
const { SHORT } = require('./helpers/scroll');
const NOTES = Array.from({ length: 6 }, (_, i) => ({
  kind: 'misconception',
  label: `Belief ${i + 1}`,
  principle: `Principle ${i + 1}`,
  belief: `The learner believes thing number ${i + 1}, at length, `.repeat(6),
  said: `And here is the sentence they actually said about ${i + 1}. `.repeat(4),
  fix: `Here is the correction for ${i + 1}, written out fully. `.repeat(10),
  principle_id: `P${i + 1}`,
  score: 30 + i,
  quote_turn: i + 1,
  problem: { id: `LC${100 + i}`, title: `Problem ${i + 1}`, why: 'Because it separates the belief.' },
}));
const CARDS = [
  ...NOTES,
  { kind: 'held', label: 'Held idea A', principle_id: 'P7', score: 88 },
  { kind: 'unprobed', label: 'Never asked about B', principle_id: 'P8' },
  { kind: 'gap', label: 'Nothing produced C', principle_id: 'P9', score: 20 },
];
const RESULT = {
  status: 'ready',
  studentReport: 'A prose fallback that should not be used.',
  cards: CARDS,
  transfer: { title: 'Externalities and the Coase theorem' },
  principleGaps: [], gapClasses: [], lectureScore: 62,
};
const TRANSCRIPT = {
  turns: Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: `Turn ${i + 1}. ${'Some substantive back and forth about the material. '.repeat(5)}`,
  })),
};


test('arr last', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({ contentType:'application/javascript', body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:"t",user:{id:"u"}}}})}})};' }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: TRANSCRIPT }));
  await page.setViewportSize(SHORT);
  await page.goto('/probe.html?sessionId=s1');
  await page.waitForSelector('.arr');
  console.log('TREE '+JSON.stringify(await page.evaluate(() => {
    const arr=document.querySelector('.arr');
    const kids=[...arr.children].map(e=>e.tagName+'#'+e.id+'.'+e.className+' bottom='+Math.round(e.getBoundingClientRect().bottom));
    // deepest last element by document position inside .arr
    const all=[...arr.querySelectorAll('*')];
    const last=all[all.length-1];
    return { kids, lastSel:last.tagName+'#'+last.id+'.'+last.className, arrBottom:Math.round(arr.getBoundingClientRect().bottom),
             belowArr:[...document.querySelector('#resultScreen').children].map(e=>e.tagName+'#'+e.id+'.'+e.className+' b='+Math.round(e.getBoundingClientRect().bottom)) };
  }),null,1));
});
