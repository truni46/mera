-- Agent configurations, shaped after LibreChat's `agent` document
-- (`packages/data-schemas/src/schema/agent.ts`) but keeping only the fields a
-- single-agent runtime needs. Subagent, skill and marketplace fields are left
-- out on purpose; they can be added when multi-agent lands.

CREATE TABLE IF NOT EXISTS agents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "authorId" UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    instructions TEXT,
    provider VARCHAR(50) NOT NULL,
    model VARCHAR(100) NOT NULL,
    "modelParameters" JSONB DEFAULT '{}',
    tools TEXT[] DEFAULT '{}',
    "accessLevel" INT NOT NULL DEFAULT 0,
    "recursionLimit" INT,
    "createdAt" TIMESTAMPTZ DEFAULT now(),
    "updatedAt" TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agents_author ON agents ("authorId");

DROP TRIGGER IF EXISTS trg_agents_updated_at ON agents;
CREATE TRIGGER trg_agents_updated_at
    BEFORE UPDATE ON agents
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
