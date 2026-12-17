import { getDb } from './db';

export interface CommentReaction {
    reactionId: number;
    commentId: number;
    emoji: string;
    visitorId: string;
    createdAt: string;
}

// Tillatte reaksjoner. Fiksert allowlist — emojien valideres mot denne i API-et,
// så klienten aldri kan lagre vilkårlige strenger i databasen.
export const ALLOWED_REACTIONS = ['🫪', '🤣', '🍻', '🤬', '🤢'] as const;

export interface ReactionSummary {
    emoji: string;
    count: number;
    // Om DENNE besøkende har satt reaksjonen. Alltid false fra server-renderen
    // (serveren vet ikke hvem besøkende er); fylles inn av GET-endepunktet når
    // visitorId sendes med, og av klienten etter toggling.
    mine: boolean;
}

// Alle reaksjoner for innleggets kommentarer i ÉN spørring (samme begrunnelse
// som getAllComments i comments.ts: Workers har grense på subrequests, så én
// spørring per side, ikke per kommentar). Grupperes på commentId i TS.
// visitorId er valgfri: sendes den med, merkes reaksjonene den besøkende selv
// har satt med mine=true, så klienten kan highlighte dem uten ekstra kall.
export async function getReactionsForPost(
    postId: number,
    visitorId?: string,
): Promise<Map<number, ReactionSummary[]>> {
    const db = getDb();

    const reactions = await db
        .prepare(
            `SELECT r.commentId, r.emoji, COUNT(*) AS count,
                    MAX(CASE WHEN r.visitorId = ? THEN 1 ELSE 0 END) AS mine
             FROM CommentReactions r
             JOIN Comments c ON c.commentId = r.commentId
             WHERE c.postId = ?
             GROUP BY r.commentId, r.emoji
             ORDER BY count DESC, r.emoji`,
        )
        .bind(visitorId ?? '', postId)
        .all<{ commentId: number; emoji: string; count: number; mine: number }>();

    const byComment = new Map<number, ReactionSummary[]>();
    for (const row of reactions.results) {
        const list = byComment.get(row.commentId);
        const summary = { emoji: row.emoji, count: row.count, mine: row.mine === 1 };
        if (list) {
            list.push(summary);
        } else {
            byComment.set(row.commentId, [summary]);
        }
    }

    return byComment;
}

// Alle reaksjoner for hele siden i én spørring — BlogPostRenderer rendrer alle
// innlegg på én side, så getReactionsForPost per innlegg ville blitt N+1.
// Server-renderen vet ikke hvem besøkende er, så mine er alltid false her;
// klienten henter sine egne via GET-endepunktet ved lasting.
export async function getAllReactions(): Promise<Map<number, Map<number, ReactionSummary[]>>> {
    const db = getDb();

    const reactions = await db
        .prepare(
            `SELECT c.postId, r.commentId, r.emoji, COUNT(*) AS count
             FROM CommentReactions r
             JOIN Comments c ON c.commentId = r.commentId
             GROUP BY r.commentId, r.emoji
             ORDER BY count DESC, r.emoji`,
        )
        .all<{ postId: number; commentId: number; emoji: string; count: number }>();

    const byPost = new Map<number, Map<number, ReactionSummary[]>>();
    for (const row of reactions.results) {
        let byComment = byPost.get(row.postId);
        if (!byComment) {
            byComment = new Map();
            byPost.set(row.postId, byComment);
        }
        const list = byComment.get(row.commentId);
        const summary = { emoji: row.emoji, count: row.count, mine: false };
        if (list) {
            list.push(summary);
        } else {
            byComment.set(row.commentId, [summary]);
        }
    }

    return byPost;
}

// Toggle: prøv DELETE først. meta.changes === 0 betyr at reaksjonen ikke fantes,
// så den settes. Ingen SELECT nødvendig. Hvis to raske klikk begge ser 0 og
// begge prøver INSERT, fanger UNIQUE-indeksen den andre — den tolkes som
// "allerede reagert" og returnerer bare den nye tilstanden.
export async function toggleReaction(commentId: number, emoji: string, visitorId: string): Promise<boolean> {
    const db = getDb();

    const remove = await db
        .prepare('DELETE FROM CommentReactions WHERE commentId = ? AND emoji = ? AND visitorId = ?')
        .bind(commentId, emoji, visitorId)
        .run();

    if (remove.meta.changes > 0) return false;

    try {
        await db
            .prepare('INSERT INTO CommentReactions (commentId, emoji, visitorId) VALUES (?, ?, ?)')
            .bind(commentId, emoji, visitorId)
            .run();
        return true;
    } catch (err) {
        if (err instanceof Error && /UNIQUE/i.test(err.message)) return false;
        throw err;
    }
}
