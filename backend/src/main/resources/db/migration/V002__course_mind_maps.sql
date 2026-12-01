CREATE TABLE course_mind_maps (
    id TEXT PRIMARY KEY NOT NULL,
    knowledge_base_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    root_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX ix_mind_maps_course_time ON course_mind_maps(knowledge_base_id, created_at DESC, id);
