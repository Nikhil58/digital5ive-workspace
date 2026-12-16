// Calls the server-side AI proxy (netlify/functions/ai.js). The Gemini key never
// reaches the browser. Resolves to null when AI is unavailable so callers can fall back.
export async function callAI(prompt, idToken) {
  if (!idToken) return null;
  try {
    const res = await fetch('/.netlify/functions/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ prompt })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.text === 'string' && data.text ? data.text : null;
  } catch {
    return null;
  }
}
