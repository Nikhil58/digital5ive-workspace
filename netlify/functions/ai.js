// Authenticated Gemini proxy. Set GEMINI_API_KEY in Netlify > Site settings > Environment variables.
// Callers must send a valid Firebase ID token (verified through Firebase's public REST API).
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyDsy4Look2Q_PVulqXMsJnFeA0WzDo6fkw';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) return json(503, { error: 'AI is not configured' });

  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer /i, '');
  if (!token) return json(401, { error: 'Missing token' });
  try {
    const v = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token })
    });
    if (!v.ok) return json(401, { error: 'Invalid token' });
  } catch {
    return json(502, { error: 'Token verification failed' });
  }

  let prompt;
  try {
    prompt = JSON.parse(event.body || '{}').prompt;
  } catch {
    return json(400, { error: 'Bad JSON' });
  }
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) return json(400, { error: 'Invalid prompt' });

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'You are an executive project management assistant for Digital5ive Workspace. Be concise and professional.' }] },
          contents: [{ parts: [{ text: prompt }] }]
        })
      }
    );
    if (!r.ok) return json(502, { error: `Upstream ${r.status}` });
    const data = await r.json();
    return json(200, { text: data?.candidates?.[0]?.content?.parts?.[0]?.text || '' });
  } catch {
    return json(502, { error: 'Upstream failed' });
  }
};
