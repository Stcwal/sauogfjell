CREATE TABLE IF NOT EXISTS CommentReactions (
    reactionId INTEGER PRIMARY KEY AUTOINCREMENT,
    commentId INTEGER NOT NULL REFERENCES Comments (commentId) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    visitorId TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Én reaksjon per (kommentar, emoji, besøkende). UNIQUE-indeksen er både
-- duplikatbeskyttelse og oppslagsmålet når en reaksjon toggles av.
CREATE UNIQUE INDEX IF NOT EXISTS idx_comment_reactions_unique
    ON CommentReactions (commentId, emoji, visitorId);
