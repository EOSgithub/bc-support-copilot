// Embeddings through Ollama's /api/embed (batch input).
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
export const EMBED_MODEL = process.env.EMBED_MODEL ?? "bge-m3";
export const EMBED_DIM = 1024;

export async function embed(texts: string[]): Promise<number[][]> {
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
  });
  if (!res.ok) throw new Error(`Ollama embed failed: ${res.status} ${await res.text()}`);
  const { embeddings } = (await res.json()) as { embeddings: number[][] };
  if (embeddings.length !== texts.length || embeddings.some((e) => e.length !== EMBED_DIM)) {
    throw new Error(`Unexpected embedding shape from ${EMBED_MODEL}`);
  }
  return embeddings;
}

export async function embedAll(texts: string[], batch = 32, onProgress?: (done: number) => void): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batch) {
    out.push(...(await embed(texts.slice(i, i + batch))));
    onProgress?.(out.length);
  }
  return out;
}
