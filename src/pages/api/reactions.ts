import type { APIRoute } from 'astro';
import { ALLOWED_REACTIONS, getReactionsForPost, toggleReaction } from '../../lib/reactions';

const bad = (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 400 });

// GET ?postId=&visitorId= — reaksjonsteller per kommentar for et innlegg.
// visitorId er valgfri: sendes den med, merkes reaksjonene besøkende selv har
// satt med mine=true, så klienten kan highlighte dem ved lasting.
export const GET: APIRoute = async ({ request }) => {
    const params = new URL(request.url).searchParams;
    const postId = Number(params.get('postId'));
    const visitorId = params.get('visitorId') ?? undefined;

    if (!Number.isInteger(postId) || postId < 1) return bad('postId is not a positive integer');

    const reactions = await getReactionsForPost(postId, visitorId);

    // Map → objekt nøklet på commentId, så klienten kan slå opp direkte
    return new Response(JSON.stringify({ reactions: Object.fromEntries(reactions) }), {
        headers: { 'Content-Type': 'application/json' },
    });
};

const MAX_VISITOR_ID_LENGTH = 64;

export const POST: APIRoute = async ({ request }) => {
    const { commentId, emoji, visitorId } = await request.json<{
        commentId: number;
        emoji: string;
        visitorId: string;
    }>();

    if (typeof commentId !== 'number' || !Number.isInteger(commentId) || commentId < 1) {
        return bad('commentId is not a positive integer');
    }

    // Allowlist — aldri stol på at klienten sender en "ekte" emoji
    if (typeof emoji !== 'string' || !(ALLOWED_REACTIONS as readonly string[]).includes(emoji)) {
        return bad('emoji is not allowed');
    }

    // visitorId er en tilfeldig UUID fra localStorage — spam-motstand, ikke
    // autentisering. Må være en ikke-tom begrenset streng.
    if (typeof visitorId !== 'string' || visitorId.length === 0 || visitorId.length > MAX_VISITOR_ID_LENGTH) {
        return bad('visitorId is required');
    }

    let reacted: boolean;
    try {
        reacted = await toggleReaction(commentId, emoji, visitorId);
    } catch (err) {
        // Ukjent commentId bryter foreign key-constrainten
        if (err instanceof Error && /FOREIGN KEY/i.test(err.message)) return bad('comment not found');
        throw err;
    }

    return new Response(JSON.stringify({ reacted }), {
        headers: { 'Content-Type': 'application/json' },
    });
};
