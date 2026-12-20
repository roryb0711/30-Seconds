// Receives sampled frames + loudness + optional transcript from the browser,
// asks Claude to score five sections, returns clean JSON. The API key stays here.
const SECTIONS = ['hook', 'visuals', 'audio', 'text', 'story'];
const WEIGHTS = { hook: 0.3, visuals: 0.175, audio: 0.175, text: 0.175, story: 0.175 };
const hits = new Map(); // in-memory limiter; swap for Upstash/Redis for strict limits

const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

const prompt = ({ title, loudness, transcript, times }) => `You are a blunt, expert YouTube retention coach. The frames above come from the first 30 seconds of a video, taken at ${times.join(', ')} seconds.
${title ? `Title: ${title}\n` : ''}${loudness ? `Loudness per half second (0-9, one character per 0.5s, relative to the loudest moment): ${loudness}\n` : 'No audio data was available.\n'}${transcript ? `Transcript of the opening: """${transcript}"""\n` : 'No transcript was available; judge story from the frames and say you are less certain.\n'}
Score exactly these five sections from 0 to 100. Be honest: most videos land between 40 and 75.
- hook: the first 5 seconds. Attention-grabbing opening, clear promise, no greeting or throat-clearing.
- visuals: visual pacing across all 30 seconds. Cut rate, variety, framing, movement.
- audio: from the loudness data only. Strong start, dead air, energy variation, flat delivery.
- text: on-screen text and subtitles. Present or not, legible, timed to the words, used for key points.
- story: storytelling and engagement. Anecdote or story, curiosity gap, open loops, stakes, talking to the viewer.
For each give a headline (max 12 words) and 2 or 3 specific fixes the creator can act on today, citing seconds where possible.
Return ONLY JSON: {"sections":[{"id":"hook","score":0,"headline":"","fixes":["",""]}, ... all five in the order above]}`;

function clean(raw) {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  const parsed = JSON.parse(json);
  const sections = SECTIONS.map((id) => {
    const s = (parsed.sections || []).find((x) => x.id === id);
    if (!s) throw new Error('missing ' + id);
    return { id, score: clamp(s.score), headline: String(s.headline || ''), fixes: (s.fixes || []).slice(0, 3).map(String) };
  });
  const overall = clamp(sections.reduce((a, s) => a + s.score * WEIGHTS[s.id], 0));
  return { overall, sections };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Server is not configured.' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 36e5);
  if (recent.length >= Number(process.env.FREE_LIMIT_PER_HOUR || 8)) {
    return res.status(429).json({ error: 'You have hit the free limit for this hour. Try again later.' });
  }
  hits.set(ip, [...recent, now]);

  const { frames, times = [], loudness = '', transcript = '', title = '' } = req.body || {};
  if (!Array.isArray(frames) || frames.length < 1 || frames.length > 12) {
    return res.status(400).json({ error: 'Send between 1 and 12 frames.' });
  }
  const content = [];
  frames.forEach((b64, i) => {
    content.push({ type: 'text', text: `Frame ${i + 1} (${times[i] ?? i}s):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: String(b64) } });
  });
  content.push({ type: 'text', text: prompt({ title: String(title).slice(0, 200), loudness: String(loudness).slice(0, 80), transcript: String(transcript).slice(0, 2500), times: times.length ? times : frames.map((_, i) => i) }) });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 1500, messages: [{ role: 'user', content }] }),
    });
    if (!r.ok) throw new Error('upstream ' + r.status);
    const data = await r.json();
    return res.status(200).json(clean((data.content || []).map((c) => c.text || '').join('')));
  } catch (e) {
    return res.status(502).json({ error: 'The analysis did not come back. Please try again.' });
  }
}
