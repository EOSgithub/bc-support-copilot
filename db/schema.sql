-- Search index: one table for all sources (docs, kb, helpdesk). Rebuilt from scratch by `npm run ingest`.
CREATE EXTENSION IF NOT EXISTS vector;

DROP TABLE IF EXISTS chunks;
CREATE TABLE chunks (
  id            text PRIMARY KEY,          -- docs:<file>#<n>, kb:KB-0012, helpdesk:HD-21044
  source        text NOT NULL CHECK (source IN ('docs', 'kb', 'helpdesk')),
  doc_id        text NOT NULL,             -- file name without .md, KB id or helpdesk ticket number
  chunk_no      int  NOT NULL,
  title         text NOT NULL,
  heading       text NOT NULL DEFAULT '',
  url           text,
  content       text NOT NULL,
  lang          text NOT NULL CHECK (lang IN ('en', 'it', 'mixed')),
  status        text,                      -- published | draft | obsolete | closed
  updated_at    date,
  superseded_by text,                      -- KB id that replaces this entry
  meta          jsonb NOT NULL DEFAULT '{}',
  -- Full-text search in the entry's own language; mixed EN/IT notes use the unstemmed 'simple' config.
  tsv tsvector GENERATED ALWAYS AS (
    to_tsvector(
      CASE lang WHEN 'en' THEN 'english'::regconfig WHEN 'it' THEN 'italian'::regconfig ELSE 'simple'::regconfig END,
      title || ' ' || heading || ' ' || content)
  ) STORED,
  embedding vector(1024) NOT NULL          -- bge-m3
);

CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX chunks_source_idx ON chunks (source);

-- Index version and ingestion facts, used to key cached eval results.
CREATE TABLE IF NOT EXISTS index_meta (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- Read access for docs-mcp's role (created by db/seed.sql). db-mcp's role gets nothing here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'copilot_docs') THEN
    GRANT SELECT ON chunks, index_meta TO copilot_docs;
  END IF;
END $$;
